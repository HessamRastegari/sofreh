import { describe, expect, it } from 'vitest';
import { buildTrack, pickQuality, sample, sliceLayout, splitWords, stackLayout } from '../../src/web/landing3d/motion.ts';

describe('pickQuality', () => {
  const base = { webgl: true, reducedMotion: false, width: 1440, dpr: 2, cores: 8 };

  it('falls back to static images without WebGL', () => {
    expect(pickQuality({ ...base, webgl: false }).mode).toBe('static');
  });

  it('keeps 3D but stops ambient motion when reduced motion is requested', () => {
    const q = pickQuality({ ...base, reducedMotion: true });
    expect(q.mode).toBe('full');
    expect(q.ambient).toBe(false);
    expect(q.smoothScroll).toBe(false);
  });

  it('uses a lighter tier on phones and caps pixel ratio at 1.5', () => {
    const q = pickQuality({ ...base, width: 390, dpr: 3, cores: 6 });
    expect(q.mode).toBe('lite');
    expect(q.dpr).toBeLessThanOrEqual(1.5);
    expect(q.flakes).toBeLessThan(pickQuality(base).flakes);
  });

  it('caps desktop pixel ratio at 2', () => {
    expect(pickQuality({ ...base, dpr: 3 }).dpr).toBe(2);
  });

  it('treats weak desktops (<=2 cores) as lite', () => {
    expect(pickQuality({ ...base, cores: 2 }).mode).toBe('lite');
  });
});

describe('splitWords', () => {
  it('splits on spaces and keeps punctuation with its word', () => {
    expect(splitWords('Precision is everything.')).toEqual(['Precision', 'is', 'everything.']);
  });

  it('never breaks a Persian word at a zero-width non-joiner', () => {
    expect(splitWords('هر سفارشی نوشتنی نیست.')).toEqual(['هر', 'سفارشی', 'نوشتنی', 'نیست.']);
    expect(splitWords('سفارش‌های شما')).toEqual(['سفارش‌های', 'شما']);
  });

  it('collapses repeated whitespace', () => {
    expect(splitWords('  a   b ')).toEqual(['a', 'b']);
  });
});

describe('sliceLayout', () => {
  it('places slices edge to edge when closed', () => {
    const s = sliceLayout(5, 0.2, 0);
    for (let i = 1; i < s.length; i++) expect(s[i]!.x - s[i - 1]!.x).toBeCloseTo(0.2);
  });

  it('is centred on zero', () => {
    for (const t of [0, 0.5, 1]) {
      const s = sliceLayout(6, 0.2, t);
      expect(s.reduce((a, b) => a + b.x, 0)).toBeCloseTo(0);
    }
  });

  it('opens gaps and fans slices as t grows, keeping order', () => {
    const closed = sliceLayout(5, 0.2, 0);
    const open = sliceLayout(5, 0.2, 1);
    expect(open[4]!.x - open[0]!.x).toBeGreaterThan(closed[4]!.x - closed[0]!.x);
    for (let i = 1; i < open.length; i++) expect(open[i]!.x).toBeGreaterThan(open[i - 1]!.x);
    expect(Math.abs(open[0]!.rotY)).toBeGreaterThan(0);
    expect(closed.every((c) => c.rotY === 0)).toBe(true);
  });

  it('clamps t outside 0..1', () => {
    expect(sliceLayout(3, 0.2, -1)).toEqual(sliceLayout(3, 0.2, 0));
    expect(sliceLayout(3, 0.2, 2)).toEqual(sliceLayout(3, 0.2, 1));
  });
});

describe('stackLayout', () => {
  const heights = [0.4, 0.1, 0.25, 0.05, 0.5];

  it('stacks layers touching when closed, bottom first', () => {
    const ys = stackLayout(heights, 0, 0.5);
    // centre of each layer = previous top + half its height
    let top = ys[0]! - heights[0]! / 2;
    heights.forEach((h, i) => { expect(ys[i]).toBeCloseTo(top + h / 2); top += h; });
  });

  it('adds the full gap between every layer when open', () => {
    const closed = stackLayout(heights, 0, 0.5);
    const open = stackLayout(heights, 1, 0.5);
    for (let i = 1; i < heights.length; i++) {
      expect((open[i]! - open[i - 1]!) - (closed[i]! - closed[i - 1]!)).toBeCloseTo(0.5);
    }
  });

  it('keeps the whole stack centred vertically', () => {
    for (const t of [0, 0.3, 1]) {
      const ys = stackLayout(heights, t, 0.5);
      const bottom = ys[0]! - heights[0]! / 2;
      const top = ys[ys.length - 1]! + heights[heights.length - 1]! / 2;
      expect(bottom + top).toBeCloseTo(0);
    }
  });
});

describe('keyframe tracks', () => {
  const track = buildTrack(
    [
      { at: 100, v: { x: 0, y: 0 } },
      { at: 0, v: { x: 10 } },        // out of order on purpose
      { at: 200, v: { y: 4 } },        // x carried forward from the previous key
    ],
    { x: -1, y: -1, s: 1 },
  );

  it('sorts keys and fills missing values from the previous key (or defaults)', () => {
    expect(track.map((k) => k.at)).toEqual([0, 100, 200]);
    expect(track[0]!.v).toEqual({ x: 10, y: -1, s: 1 });
    expect(track[2]!.v).toEqual({ x: 0, y: 4, s: 1 });
  });

  it('holds the first and last values outside the range', () => {
    expect(sample(track, -50)).toEqual(track[0]!.v);
    expect(sample(track, 999)).toEqual(track[2]!.v);
  });

  it('hits keys exactly and eases between them', () => {
    expect(sample(track, 100)).toEqual({ x: 0, y: 0, s: 1 });
    const mid = sample(track, 150);
    expect(mid.y).toBeCloseTo(2);                  // smoothstep is symmetric at the midpoint
    const early = sample(track, 110);
    expect(early.y).toBeLessThan(0.4);             // eased: slower than linear at the start
    expect(early.y).toBeGreaterThan(0);
  });
});
