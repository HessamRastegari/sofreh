/** Pure layout and capability helpers for the landing film. No DOM, no three.js: unit-tested. */

export interface Capabilities { webgl: boolean; reducedMotion: boolean; width: number; dpr: number; cores: number }
export interface Quality {
  /** static = photos only; lite = phones / weak machines; full = desktop */
  mode: 'static' | 'full' | 'lite';
  dpr: number;
  flakes: number;
  shadows: boolean;
  /** idle motion: drifting flakes, slow turntable */
  ambient: boolean;
  smoothScroll: boolean;
}

export function pickQuality(c: Capabilities): Quality {
  const ambient = !c.reducedMotion;
  if (!c.webgl) return { mode: 'static', dpr: 1, flakes: 0, shadows: false, ambient, smoothScroll: false };
  const lite = c.width < 820 || c.cores <= 2;
  return lite
    ? { mode: 'lite', dpr: Math.min(c.dpr, 1.5), flakes: 70, shadows: false, ambient, smoothScroll: false }
    : { mode: 'full', dpr: Math.min(c.dpr, 2), flakes: 220, shadows: true, ambient, smoothScroll: ambient };
}

/** Split a headline into words for masked reveals. Persian words joined by ZWNJ stay whole. */
export function splitWords(text: string): string[] {
  return text.split(/[ \t\n\r]+/).filter(Boolean);
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/**
 * Slices of a steak along X. Closed (t=0): edge to edge. Open (t=1): each gap
 * grows to 1.2 slice widths and the slices fan around Y like a sliced loaf.
 */
export function sliceLayout(n: number, width: number, t: number): { x: number; rotY: number }[] {
  const k = clamp01(t);
  const step = width * (1 + 1.2 * k);
  const mid = (n - 1) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: (i - mid) * step, rotY: (i - mid) * 0.12 * k }));
}

/** Y centres of stacked layers (bottom first), centred on 0, with `gap * t` between each pair. */
export function stackLayout(heights: number[], t: number, gap: number): number[] {
  const g = gap * clamp01(t);
  const total = heights.reduce((a, b) => a + b, 0) + g * (heights.length - 1);
  let y = -total / 2;
  return heights.map((h) => { const c = y + h / 2; y += h + g; return c; });
}

export type Pose = Record<string, number>;
export interface Key { at: number; v: Pose }

/** Sort keys by position and give every key a full pose (missing values carried from the previous key, else defaults). */
export function buildTrack(keys: { at: number; v: Partial<Pose> }[], defaults: Pose): Key[] {
  const sorted = [...keys].sort((a, b) => a.at - b.at);
  let prev: Pose = { ...defaults };
  return sorted.map((k) => {
    const v: Pose = { ...prev };
    for (const [name, val] of Object.entries(k.v)) if (val !== undefined) v[name] = val;
    prev = v;
    return { at: k.at, v };
  });
}

/** Pose at position `at`, smoothstep-eased between the surrounding keys. */
export function sample(track: Key[], at: number): Pose {
  if (at <= track[0]!.at) return { ...track[0]!.v };
  const last = track[track.length - 1]!;
  if (at >= last.at) return { ...last.v };
  let i = 1;
  while (track[i]!.at < at) i++;
  const a = track[i - 1]!, b = track[i]!;
  const t0 = (at - a.at) / (b.at - a.at);
  const t = t0 * t0 * (3 - 2 * t0);
  const out: Pose = {};
  for (const k of Object.keys(a.v)) out[k] = a.v[k]! + (b.v[k]! - a.v[k]!) * t;
  return out;
}
