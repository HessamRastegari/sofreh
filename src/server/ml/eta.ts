// Kitchen prep-time (ETA) prediction.
//
// A per-restaurant ridge regression trained on that restaurant's own order
// history: every order that goes accepted → ready is a labelled example.
// No external model or API is involved; training is a few milliseconds of
// linear algebra on the application server.
//
// Safety rails:
//  * a model is only trained with >= MIN_SAMPLES completed orders,
//  * evaluation is chronological (train on the past, test on the most recent orders),
//  * a model is only activated if it beats the naive baseline by >= 10% MAE,
//  * predictions are clamped and carry an empirical uncertainty band,
//  * whenever no active model exists, the baseline is used and labelled as such.

export interface EtaItem { prepMinutes: number; quantity: number }

export interface EtaFeatures {
  maxPrep: number;      // slowest dish on the ticket (what a menu card would promise)
  extraPrep: number;    // remaining prep-minutes of work beyond the slowest dish
  quantity: number;     // number of plates
  openTickets: number;  // orders already accepted/preparing when this one was accepted
  peak: number;         // 1 during lunch/dinner rush (restaurant local time)
  weekend: number;      // 1 on Thursday/Friday (Iranian weekend)
}

export const FEATURE_NAMES: readonly (keyof EtaFeatures)[] = ['maxPrep', 'extraPrep', 'quantity', 'openTickets', 'peak', 'weekend'];

export const MIN_SAMPLES = 40;
const RIDGE_LAMBDA = 1.0;
const TEST_FRACTION = 0.2;
const ACTIVATION_IMPROVEMENT = 0.9; // model MAE must be <= 90% of baseline MAE
const MIN_MINUTES = 1;
const MAX_MINUTES = 180;

export function buildFeatures(input: { items: EtaItem[]; openTickets: number; acceptedAt: Date; timezone: string }): EtaFeatures {
  const maxPrep = Math.max(0, ...input.items.map((i) => i.prepMinutes));
  const totalPrep = input.items.reduce((s, i) => s + i.prepMinutes * i.quantity, 0);
  const quantity = input.items.reduce((s, i) => s + i.quantity, 0);
  const { hour, minute, weekday } = localTime(input.acceptedAt, input.timezone);
  const hm = hour + minute / 60;
  const peak = (hm >= 12.5 && hm < 15) || (hm >= 19.5 && hm < 23) ? 1 : 0;
  const weekend = weekday === 'Thu' || weekday === 'Fri' ? 1 : 0;
  return { maxPrep, extraPrep: totalPrep - maxPrep, quantity, openTickets: input.openTickets, peak, weekend };
}

function localTime(d: Date, timeZone: string): { hour: number; minute: number; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  return { hour: Number(get('hour')), minute: Number(get('minute')), weekday: get('weekday') };
}

/** What the restaurant would quote without the model: the slowest dish's menu prep time. */
export function baselineMinutes(f: EtaFeatures): number {
  return f.maxPrep;
}

export interface EtaModelParams {
  kind: 'ridge-v1';
  features: readonly (keyof EtaFeatures)[];
  mean: number[];
  std: number[];
  weights: number[];
  bias: number;
  residualLow: number;   // 10th percentile of held-out residuals
  residualHigh: number;  // 90th percentile of held-out residuals
}

export interface TrainingSample { features: EtaFeatures; minutes: number; at: Date }

export type TrainResult =
  | { ok: false; reason: 'insufficient_data'; samples: number; required: number }
  | {
      ok: true;
      model: {
        params: EtaModelParams;
        nTrain: number;
        nTest: number;
        maeModel: number;
        maeBaseline: number;
        activate: boolean;
        trainedUntil: string;
      };
    };

export function trainEtaModel(samples: TrainingSample[]): TrainResult {
  if (samples.length < MIN_SAMPLES) return { ok: false, reason: 'insufficient_data', samples: samples.length, required: MIN_SAMPLES };

  const sorted = [...samples].sort((a, b) => a.at.getTime() - b.at.getTime());
  const nTest = Math.max(10, Math.floor(sorted.length * TEST_FRACTION));
  const train = sorted.slice(0, sorted.length - nTest);
  const test = sorted.slice(sorted.length - nTest);

  const X = train.map((s) => FEATURE_NAMES.map((k) => s.features[k]));
  const y = train.map((s) => s.minutes);
  const d = FEATURE_NAMES.length;

  const mean = Array.from({ length: d }, (_, j) => avg(X.map((r) => r[j]!)));
  const std = Array.from({ length: d }, (_, j) => {
    const sd = Math.sqrt(avg(X.map((r) => (r[j]! - mean[j]!) ** 2)));
    return sd > 1e-9 ? sd : 1;
  });
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]!) / std[j]!));
  const yMean = avg(y);

  // (ZᵀZ + λI) w = Zᵀ(y − ȳ)
  const A = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => Z.reduce((s, r) => s + r[i]! * r[j]!, 0) + (i === j ? RIDGE_LAMBDA : 0)));
  const b = Array.from({ length: d }, (_, i) => Z.reduce((s, r, n) => s + r[i]! * (y[n]! - yMean), 0));
  const weights = solve(A, b);

  const params: EtaModelParams = { kind: 'ridge-v1', features: FEATURE_NAMES, mean, std, weights, bias: yMean, residualLow: 0, residualHigh: 0 };

  const residuals = test.map((s) => s.minutes - rawPredict(params, s.features));
  const maeModel = avg(test.map((s) => Math.abs(s.minutes - clamp(rawPredict(params, s.features)))));
  const maeBaseline = avg(test.map((s) => Math.abs(s.minutes - baselineMinutes(s.features))));
  params.residualLow = quantile(residuals, 0.1);
  params.residualHigh = quantile(residuals, 0.9);

  return {
    ok: true,
    model: {
      params,
      nTrain: train.length,
      nTest: test.length,
      maeModel: round3(maeModel),
      maeBaseline: round3(maeBaseline),
      activate: maeModel <= maeBaseline * ACTIVATION_IMPROVEMENT,
      trainedUntil: train[train.length - 1]!.at.toISOString(),
    },
  };
}

export interface EtaPrediction { minutes: number; low: number; high: number }

export function predictEta(params: EtaModelParams, f: EtaFeatures): EtaPrediction {
  const p = clamp(rawPredict(params, f));
  return {
    minutes: half(p),
    low: half(clamp(Math.min(p, p + params.residualLow))),
    high: half(clamp(Math.max(p, p + params.residualHigh))),
  };
}

export function baselinePrediction(f: EtaFeatures): EtaPrediction {
  const m = clamp(baselineMinutes(f));
  return { minutes: m, low: m, high: m };
}

/** Per-feature contribution in minutes, for explaining a prediction to staff. */
export function explain(params: EtaModelParams, f: EtaFeatures): Record<string, number> {
  const out: Record<string, number> = {};
  params.features.forEach((k, j) => {
    out[k] = round1(((f[k] - params.mean[j]!) / params.std[j]!) * params.weights[j]!);
  });
  return out;
}

export function isEtaModelParams(v: unknown): v is EtaModelParams {
  const p = v as EtaModelParams;
  return !!p && p.kind === 'ridge-v1' && Array.isArray(p.weights) && p.weights.length === FEATURE_NAMES.length
    && Array.isArray(p.mean) && Array.isArray(p.std) && typeof p.bias === 'number' && p.weights.every(Number.isFinite);
}

function rawPredict(p: EtaModelParams, f: EtaFeatures): number {
  return p.bias + p.features.reduce((s, k, j) => s + ((f[k] - p.mean[j]!) / p.std[j]!) * p.weights[j]!, 0);
}

/** Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const pv = M[c]![c]!;
    if (Math.abs(pv) < 1e-12) continue; // ridge term keeps this from happening in practice
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const factor = M[r]![c]! / pv;
      for (let k = c; k <= n; k++) M[r]![k]! -= factor * M[c]![k]!;
    }
  }
  return M.map((row, i) => (Math.abs(row[i]!) < 1e-12 ? 0 : row[n]! / row[i]!));
}

const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const clamp = (m: number) => Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, m));
const half = (m: number) => Math.round(m * 2) / 2;
const round1 = (m: number) => Math.round(m * 10) / 10;
const round3 = (m: number) => Math.round(m * 1000) / 1000;
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}
