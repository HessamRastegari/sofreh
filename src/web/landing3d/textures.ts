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
  t.anisotropy = 8;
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

/* ---------------------------------------------------------------- burger */
// Burger textures are drawn at 1024px. Lathe UVs run v=0 at the base centre to
// v=1 at the top centre, so each bun texture is a vertical band map.

/** Draws a layer on a scratch canvas and composites it with one blur pass (cheap on the GPU). */
function soft(ctx: CanvasRenderingContext2D, blur: number, draw: (o: CanvasRenderingContext2D) => void) {
  const [o, octx] = canvas(ctx.canvas.width);
  draw(octx);
  ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(o, 0, 0);
  ctx.filter = 'none';
}

function blobs(ctx: CanvasRenderingContext2D, n: number, x0: number, y0: number, w: number, h: number,
  colors: string[], rMin: number, rMax: number, aMin: number, aMax: number, r: () => number) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)]!;
    ctx.globalAlpha = aMin + r() * (aMax - aMin);
    const rx = rMin + r() * (rMax - rMin);
    ctx.beginPath(); ctx.ellipse(x0 + r() * w, y0 + r() * h, rx, rx * (0.4 + r() * 0.6), r() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Toasted crumb: pale bread with open pores and browned patches. Drawn into a band. */
function crumb(ctx: CanvasRenderingContext2D, S: number, y0: number, h: number, r: () => number) {
  ctx.fillStyle = '#e6c48c'; ctx.fillRect(0, y0, S, h);
  soft(ctx, 10, (o) => blobs(o, 60, 0, y0, S, h, ['#c98d4a', '#b47234', '#d9a764'], 20, 60, 0.3, 0.6, r));   // toasting
  soft(ctx, 1, (o) => blobs(o, 1400, 0, y0, S, h, ['#a9773f', '#c4925a', '#8d5f2e'], 1, 4, 0.25, 0.6, r));   // pores
  blobs(ctx, 600, 0, y0, S, h, ['#f6e3bb'], 1, 3, 0.3, 0.6, r);                            // crumb highlights
  ctx.filter = 'none';
}

/** Brioche skin: glazed, deep golden to chestnut, with fine mottling and soft streaks. */
function skin(ctx: CanvasRenderingContext2D, S: number, y0: number, h: number, light: string, dark: string, r: () => number, darkAtTop: boolean) {
  const g = ctx.createLinearGradient(0, y0 + h, 0, y0);
  if (darkAtTop) { g.addColorStop(0, light); g.addColorStop(0.3, '#a8521b'); g.addColorStop(0.7, '#7e3810'); g.addColorStop(1, dark); }
  else { g.addColorStop(0, dark); g.addColorStop(0.6, '#c06a26'); g.addColorStop(1, light); }
  ctx.fillStyle = g; ctx.fillRect(0, y0, S, h);
  soft(ctx, 18, (o) => blobs(o, 70, 0, y0, S, h, ['#7a3a12', '#d88a3e', '#9c4f1a'], 30, 90, 0.15, 0.35, r));
  soft(ctx, 2, (o) => blobs(o, 900, 0, y0, S, h, ['#6b3010', '#e0a25a', '#a35a22'], 1, 4, 0.12, 0.35, r));
  ctx.filter = 'none';
}

/** Top bun: crumb on the cut base, golden sides, glazed chestnut crown. */
export function bunTopTexture(): THREE.CanvasTexture {
  const S = 1024, r = rng(23);
  const [c, ctx] = canvas(S);
  // canvas y=0 is v=1 (top). Base (v 0..0.15) sits at the bottom of the canvas.
  skin(ctx, S, 0, S * 0.86, '#c67a33', '#5a2409', r, true);
  crumb(ctx, S, S * 0.86, S * 0.14, r);
  const edge = ctx.createLinearGradient(0, S * 0.8, 0, S * 0.88);   // pale band where the crust meets the cut
  edge.addColorStop(0, 'rgba(240,200,140,0)'); edge.addColorStop(1, 'rgba(240,205,150,0.9)');
  ctx.fillStyle = edge; ctx.fillRect(0, S * 0.8, S, S * 0.08);
  return toTexture(c, true, true);
}

/** Bottom bun: chestnut underside, golden sides, toasted crumb on the cut top. */
export function bunBottomTexture(): THREE.CanvasTexture {
  const S = 1024, r = rng(29);
  const [c, ctx] = canvas(S);
  crumb(ctx, S, 0, S * 0.18, r);
  skin(ctx, S, S * 0.18, S * 0.82, '#d38f45', '#6a2e0c', r, false);
  const edge = ctx.createLinearGradient(0, S * 0.14, 0, S * 0.24);
  edge.addColorStop(0, 'rgba(240,205,150,0.9)'); edge.addColorStop(1, 'rgba(240,200,140,0)');
  ctx.fillStyle = edge; ctx.fillRect(0, S * 0.14, S, S * 0.1);
  return toTexture(c, true, true);
}

/** Seared ground beef: lumpy, charred high points, glistening fat. Also the bump map. */
export function pattyTexture(): THREE.CanvasTexture {
  const S = 1024, r = rng(31);
  const [c, ctx] = canvas(S);
  ctx.fillStyle = '#3a1f12'; ctx.fillRect(0, 0, S, S);
  soft(ctx, 6, (o) => blobs(o, 260, 0, 0, S, S, ['#24110a', '#4d2a17', '#5e3520', '#180904'], 10, 34, 0.4, 0.8, r));
  // ground-meat lumps: many small irregular nuggets, lit on one side
  for (let i = 0; i < 5200; i++) {
    const x = r() * S, y = r() * S, rr = 2 + r() * 6;
    ctx.globalAlpha = 0.5 + r() * 0.4;
    ctx.fillStyle = ['#2a140a', '#5a321d', '#6e4126', '#1b0b05', '#7d4a2b'][Math.floor(r() * 5)]!;
    ctx.beginPath(); ctx.ellipse(x, y, rr, rr * (0.5 + r() * 0.5), r() * 3, 0, Math.PI * 2); ctx.fill();
    if (r() < 0.35) { ctx.fillStyle = '#9a6640'; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(x - rr * 0.3, y - rr * 0.3, rr * 0.35, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.filter = 'none';
  blobs(ctx, 380, 0, 0, S, S, ['#0d0402'], 2, 7, 0.5, 0.85, r);                 // char
  blobs(ctx, 260, 0, 0, S, S, ['#e2b483', '#f3d2a8'], 0.8, 2.2, 0.35, 0.8, r);  // rendered fat / juice glints
  return toTexture(c, true, true);
}

/** Tomato cross-section: skin ring, flesh, four gel-filled chambers with seeds. Planar (cylinder cap) UVs. */
export function tomatoFaceTexture(): THREE.CanvasTexture {
  const S = 512, r = rng(37), C = S / 2;
  const [c, ctx] = canvas(S);
  ctx.fillStyle = '#b8261c'; ctx.fillRect(0, 0, S, S);
  const ring = (rad: number, fill: string | CanvasGradient) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(C, C, rad, 0, Math.PI * 2); ctx.fill(); };
  ring(C, '#c0281d');                 // skin
  const flesh = ctx.createRadialGradient(C, C, 10, C, C, C * 0.96);
  flesh.addColorStop(0, '#e0583e'); flesh.addColorStop(0.7, '#cf3424'); flesh.addColorStop(1, '#b1241a');
  ring(C * 0.95, flesh);
  for (let k = 0; k < 4; k++) {       // locules
    const a = (k / 4) * Math.PI * 2 + 0.4, d = C * 0.5;
    const x = C + Math.cos(a) * d, y = C + Math.sin(a) * d;
    const gel = ctx.createRadialGradient(x, y, 4, x, y, C * 0.3);
    gel.addColorStop(0, '#ef8a5a'); gel.addColorStop(1, '#d54c30');
    ctx.fillStyle = gel; ctx.beginPath(); ctx.ellipse(x, y, C * 0.3, C * 0.22, a, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 14; i++) {    // seeds
      const sa = a + (r() - 0.5) * 0.9, sd = d + (r() - 0.5) * C * 0.28;
      ctx.fillStyle = '#f3dc9c'; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.ellipse(C + Math.cos(sa) * sd, C + Math.sin(sa) * sd, 6, 3.6, sa + 1.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#e8775a'; ctx.beginPath(); ctx.arc(C, C, C * 0.14, 0, Math.PI * 2); ctx.fill();   // core
  return toTexture(c);
}

/** Leaf lettuce from above: pale centre, saturated frilly edge, branching veins. Planar UVs. */
export function lettuceTexture(): THREE.CanvasTexture {
  const S = 1024, r = rng(41), C = S / 2;
  const [c, ctx] = canvas(S);
  const g = ctx.createRadialGradient(C, C, 0, C, C, C);
  g.addColorStop(0, '#a9cf6a'); g.addColorStop(0.45, '#64a83a'); g.addColorStop(0.85, '#3f8a24'); g.addColorStop(1, '#2f6f1a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  soft(ctx, 8, (o) => blobs(o, 90, 0, 0, S, S, ['#3f8a24', '#9ccd63', '#5ea637'], 20, 60, 0.15, 0.35, r));
  ctx.lineCap = 'round';
  for (let k = 0; k < 13; k++) {      // main veins with side branches
    const a = (k / 13) * Math.PI * 2 + r() * 0.2;
    ctx.strokeStyle = 'rgba(214, 236, 170, 0.55)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(C, C);
    ctx.quadraticCurveTo(C + Math.cos(a + 0.2) * C * 0.5, C + Math.sin(a + 0.2) * C * 0.5, C + Math.cos(a) * C * 0.98, C + Math.sin(a) * C * 0.98); ctx.stroke();
    for (let j = 1; j < 6; j++) {
      const d = C * (0.2 + j * 0.13), x = C + Math.cos(a) * d, y = C + Math.sin(a) * d;
      for (const side of [-1, 1]) {
        ctx.strokeStyle = 'rgba(200, 228, 150, 0.3)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a + side * 0.9) * C * 0.16, y + Math.sin(a + side * 0.9) * C * 0.16); ctx.stroke();
      }
    }
  }
  ctx.filter = 'none';
  return toTexture(c);
}

/** Melted cheddar: warm gradient, faint sheen variation and tiny pores. Planar UVs. */
export function cheeseTexture(): THREE.CanvasTexture {
  const S = 512, r = rng(43);
  const [c, ctx] = canvas(S);
  ctx.fillStyle = '#eb9a1c'; ctx.fillRect(0, 0, S, S);
  soft(ctx, 16, (o) => blobs(o, 50, 0, 0, S, S, ['#f2b23e', '#d97f10', '#f6c050'], 30, 80, 0.2, 0.45, r));
  ctx.filter = 'none';
  blobs(ctx, 160, 0, 0, S, S, ['#d9861a'], 0.8, 2.2, 0.3, 0.6, r);
  return toTexture(c);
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
