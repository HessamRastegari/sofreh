import * as THREE from 'three';

/** Procedural canvas textures: nothing downloaded, everything drawn at load. */

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, srgb = true, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Seeded RNG so the food looks the same on every visit. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function speckle(ctx: CanvasRenderingContext2D, size: number, n: number, colors: string[], rMax: number, r: () => number) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)]!;
    ctx.globalAlpha = 0.15 + r() * 0.5;
    ctx.beginPath();
    ctx.ellipse(r() * size, r() * size, 0.5 + r() * rMax, 0.5 + r() * rMax * 0.6, r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Seared crust: mahogany base, blistered char, a few irregular grill bands. Also the bump map. */
export function crustTexture(): THREE.CanvasTexture {
  const S = 512, r = rng(7);
  const [c, ctx] = canvas(S);
  ctx.fillStyle = '#4b2313'; ctx.fillRect(0, 0, S, S);
  // big soft colour patches: caramelised to almost black
  ctx.filter = 'blur(14px)';
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = ['#2a1009', '#6a321a', '#5a2813', '#1a0905', '#7b4220'][Math.floor(r() * 5)]!;
    ctx.globalAlpha = 0.35 + r() * 0.4;
    ctx.beginPath(); ctx.ellipse(r() * S, r() * S, 20 + r() * 70, 12 + r() * 40, r() * 3, 0, Math.PI * 2); ctx.fill();
  }
  // grill bands: chains of overlapping blurred blobs along slightly bent lines
  ctx.filter = 'blur(5px)';
  for (let band = 0; band < 4; band++) {
    const y0 = (band + 0.3 + r() * 0.4) * (S / 4);
    for (let x = -20; x < S + 20; x += 6) {
      const y = y0 + x * 0.55 - S * 0.27 + Math.sin(x * 0.02 + band) * 8;
      ctx.globalAlpha = 0.5 + r() * 0.4;
      ctx.fillStyle = r() > 0.25 ? '#140603' : '#2b0f06';
      ctx.beginPath(); ctx.ellipse(x, ((y % S) + S) % S, 9 + r() * 6, 7 + r() * 9, 0.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  speckle(ctx, S, 3200, ['#1c0b05', '#7d3f1f', '#93532a', '#2e140a'], 2.5, r);
  // rendered fat glistening on the surface
  speckle(ctx, S, 220, ['#d49a5c', '#e8b679', '#b8743e'], 2, r);
  return toTexture(c, true, true);
}

/**
 * The cut face of a medium-rare steak, drawn in the slice's own normalised
 * shape space (0..1), so it lines up with the extruded caps.
 */
export function interiorTexture(outline: (ctx: CanvasRenderingContext2D, S: number, inset: number) => void): THREE.CanvasTexture {
  const S = 512, r = rng(11);
  const [c, ctx] = canvas(S);
  ctx.fillStyle = '#2b150c'; ctx.fillRect(0, 0, S, S);
  const layer = (inset: number, fill: string | CanvasGradient) => { ctx.fillStyle = fill; outline(ctx, S, inset); ctx.fill(); };
  layer(0, '#3a1d10');            // crust
  layer(0.035, '#7a4a3c');        // grey-brown cooked band
  layer(0.075, '#a65059');        // transition
  const core = ctx.createRadialGradient(S / 2, S * 0.55, S * 0.05, S / 2, S * 0.55, S * 0.5);
  core.addColorStop(0, '#d0606b'); core.addColorStop(0.6, '#bf4f5c'); core.addColorStop(1, '#a24453');
  layer(0.11, core);
  // marbling: thin wavy fat lines, clipped to the meat
  ctx.save(); outline(ctx, S, 0.08); ctx.clip();
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(245, 214, 205, ${0.18 + r() * 0.3})`;
    ctx.lineWidth = 0.6 + r() * 2.2;
    ctx.beginPath();
    let x = r() * S, y = r() * S;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += (r() - 0.5) * 50; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  speckle(ctx, S, 500, ['#e3848e', '#8f3443'], 2.5, r);
  ctx.restore();
  return toTexture(c);
}

export function noiseTexture(seed: number, base: string, colors: string[], n = 2200, rMax = 5): THREE.CanvasTexture {
  const S = 256, r = rng(seed);
  const [c, ctx] = canvas(S);
  ctx.fillStyle = base; ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, n, colors, rMax, r);
  return toTexture(c, true, true);
}

/** Brioche bun: warm golden gradient, darker crown. Used on a lathe (v runs bottom→top). */
export function bunTexture(): THREE.CanvasTexture {
  const S = 256, r = rng(23);
  const [c, ctx] = canvas(S);
  const g = ctx.createLinearGradient(0, S, 0, 0);
  g.addColorStop(0, '#efcf95'); g.addColorStop(0.22, '#cf8a3c'); g.addColorStop(0.65, '#a9581e'); g.addColorStop(1, '#8a4616');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, 900, ['#7d4218', '#e6b673', '#a65a22'], 3, r);
  return toTexture(c, true, true);
}

/** Soft radial dot used for warm bokeh behind the food. */
export function bokehTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = canvas(S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTexture(c);
}
