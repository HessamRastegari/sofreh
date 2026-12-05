import { describe, expect, it } from 'vitest';
import { etaProgress } from '../../src/web/lib/etaProgress.ts';

const order = (acceptedAt: string | null) => ({ acceptedAt, eta: { minutes: 20, low: 15, high: 26, source: 'model' } });

describe('kitchen ticket progress', () => {
  it('measures minutes since acceptance against the promise', () => {
    const p = etaProgress(order('2026-12-05T10:00:00Z'), Date.parse('2026-12-05T10:10:00Z'))!;
    expect(p.elapsed).toBe(10);
    expect(p.ratio).toBe(0.5);
    expect(p.late).toBe(false);
  });

  it('never shows negative time when the device clock is a little behind the server', () => {
    const p = etaProgress(order('2026-12-05T10:00:05Z'), Date.parse('2026-12-05T10:00:00Z'))!;
    expect(p.elapsed).toBe(0);
    expect(p.ratio).toBe(0);
  });

  it('flags a ticket as late past the upper bound, and caps the bar', () => {
    const p = etaProgress(order('2026-12-05T10:00:00Z'), Date.parse('2026-12-05T10:40:00Z'))!;
    expect(p.late).toBe(true);
    expect(p.ratio).toBe(1.25);
  });

  it('has nothing to show before acceptance or without an estimate', () => {
    expect(etaProgress(order(null), Date.now())).toBeNull();
    expect(etaProgress({ acceptedAt: '2026-12-05T10:00:00Z', eta: null }, Date.now())).toBeNull();
  });
});
