import { describe, expect, it } from 'vitest';
import { baselineMinutes, buildFeatures, predictEta, trainEtaModel, type TrainingSample } from '../../src/server/ml/eta.ts';
import { mulberry32 } from '../../src/server/db/random.ts';

/** Synthetic kitchen whose true prep time depends on load and order size. */
function simulate(n: number, seed = 7): TrainingSample[] {
  const rnd = mulberry32(seed);
  const out: TrainingSample[] = [];
  for (let i = 0; i < n; i++) {
    const items = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({
      prepMinutes: 5 + Math.floor(rnd() * 20),
      quantity: 1 + Math.floor(rnd() * 2),
    }));
    const acceptedAt = new Date(Date.UTC(2026, 10, 1 + (i % 28), 6 + Math.floor(rnd() * 14), 0));
    const f = buildFeatures({ items, openTickets: Math.floor(rnd() * 8), acceptedAt, timezone: 'Asia/Tehran' });
    const y = f.maxPrep + 0.8 * f.extraPrep * 0.25 + 2.1 * f.openTickets + 3 * f.peak + (rnd() - 0.5) * 3;
    out.push({ features: f, minutes: Math.max(2, y), at: acceptedAt });
  }
  return out;
}

describe('ETA features', () => {
  it('derives order-size and load features', () => {
    const f = buildFeatures({
      items: [{ prepMinutes: 20, quantity: 2 }, { prepMinutes: 8, quantity: 1 }],
      openTickets: 3,
      acceptedAt: new Date('2026-11-27T17:00:00Z'), // Friday 20:30 Tehran → peak & weekend
      timezone: 'Asia/Tehran',
    });
    expect(f.maxPrep).toBe(20);
    expect(f.extraPrep).toBe(28); // 20*2 + 8 - 20
    expect(f.quantity).toBe(3);
    expect(f.openTickets).toBe(3);
    expect(f.peak).toBe(1);
    expect(f.weekend).toBe(1);
  });

  it('baseline is the slowest dish on the menu card', () => {
    expect(baselineMinutes(buildFeatures({ items: [{ prepMinutes: 12, quantity: 3 }], openTickets: 9, acceptedAt: new Date(), timezone: 'UTC' }))).toBe(12);
  });
});

describe('ETA model training', () => {
  it('learns kitchen load and beats the naive baseline on held-out orders', () => {
    const result = trainEtaModel(simulate(400));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model.maeModel).toBeLessThan(result.model.maeBaseline * 0.5);
    expect(result.model.nTest).toBeGreaterThan(50);
    expect(result.model.activate).toBe(true);
  });

  it('is chronological: tests on the most recent orders, not a random shuffle', () => {
    const samples = simulate(200);
    const result = trainEtaModel(samples);
    if (!result.ok) throw new Error('expected training to succeed');
    const lastTrain = result.model.trainedUntil;
    const sortedTimes = samples.map((s) => s.at.getTime()).sort((a, b) => a - b);
    expect(new Date(lastTrain).getTime()).toBeLessThanOrEqual(sortedTimes[sortedTimes.length - result.model.nTest]!);
  });

  it('refuses to train on too little history', () => {
    const result = trainEtaModel(simulate(10));
    expect(result).toEqual({ ok: false, reason: 'insufficient_data', samples: 10, required: 40 });
  });

  it('does not activate a model that is worse than the baseline', () => {
    // pure noise target: the baseline is as good as anything
    const rnd = mulberry32(3);
    const samples = simulate(300).map((s) => ({ ...s, minutes: s.features.maxPrep + (rnd() - 0.5) * 2 }));
    const result = trainEtaModel(samples);
    if (!result.ok) throw new Error('expected training to run');
    expect(result.model.activate).toBe(false);
  });

  it('predicts with an uncertainty band and clamps to a sane range', () => {
    const result = trainEtaModel(simulate(400));
    if (!result.ok) throw new Error('expected training to succeed');
    const busy = buildFeatures({ items: [{ prepMinutes: 18, quantity: 1 }], openTickets: 7, acceptedAt: new Date('2026-11-27T17:00:00Z'), timezone: 'Asia/Tehran' });
    const quiet = buildFeatures({ items: [{ prepMinutes: 18, quantity: 1 }], openTickets: 0, acceptedAt: new Date('2026-11-24T08:00:00Z'), timezone: 'Asia/Tehran' });
    const pBusy = predictEta(result.model.params, busy);
    const pQuiet = predictEta(result.model.params, quiet);
    expect(pBusy.minutes).toBeGreaterThan(pQuiet.minutes + 10);
    expect(pBusy.low).toBeLessThanOrEqual(pBusy.minutes);
    expect(pBusy.high).toBeGreaterThanOrEqual(pBusy.minutes);
    expect(pQuiet.minutes).toBeGreaterThanOrEqual(1);
  });
});
