import Lenis from 'lenis';
import type { Quality } from './motion.ts';

/**
 * Drives the landing film from one requestAnimationFrame loop:
 * smooth scroll → per-chapter progress → CSS variables (--p, --e) and,
 * when WebGL is on, the 3D scene. DOM motion is CSS reading those numbers,
 * so React keeps owning the markup.
 */

export interface FrameInfo {
  scrollY: number; vh: number; vw: number; time: number; dt: number;
  /** chapter top in px from document start, by chapter name */
  tops: Record<string, number>;
  /** sticky progress 0..1 per chapter */
  p: Record<string, number>;
  pointer: { x: number; y: number };
  rtl: boolean;
}
export interface SceneLike { frame(f: FrameInfo): void; resize(w: number, h: number): void; dispose(): void }
export interface Stage { scrollTo(chapter: string): void; dispose(): void }

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => t * t * (3 - 2 * t);

export function startStage(root: HTMLElement, q: Quality, scene: SceneLike | null): Stage {
  const chapters = [...root.querySelectorAll<HTMLElement>('[data-chapter]')];
  const names = chapters.map((c) => c.dataset.chapter!);
  const dots = [...root.querySelectorAll<HTMLElement>('[data-dot]')];
  const html = document.documentElement;
  let tops: Record<string, number> = {}, heights: Record<string, number> = {};
  let vh = innerHeight, vw = innerWidth;

  const measure = () => {
    vh = innerHeight; vw = innerWidth;
    tops = {}; heights = {};
    for (const c of chapters) {
      const r = c.getBoundingClientRect();
      tops[c.dataset.chapter!] = r.top + scrollY;
      heights[c.dataset.chapter!] = r.height;
    }
    scene?.resize(vw, vh);
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(root);
  addEventListener('resize', measure);

  const lenis = q.smoothScroll ? new Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.9 }) : null;

  // word reveals: a block animates in once it is a third into view
  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add('in')), { threshold: 0.3 });
  const watchReveals = () => root.querySelectorAll('[data-reveal]:not(.in)').forEach((el) => io.observe(el));
  watchReveals();
  const mo = new MutationObserver(watchReveals);
  mo.observe(root, { childList: true, subtree: true });

  // pointer, custom cursor and magnetic buttons (fine pointers only)
  const pointer = { x: 0, y: 0 };
  const fine = matchMedia('(pointer: fine)').matches && q.ambient;
  let cursor: HTMLDivElement | null = null;
  const cur = { x: vw / 2, y: vh / 2, tx: vw / 2, ty: vh / 2 };
  const onMove = (e: PointerEvent) => {
    pointer.x = (e.clientX / vw) * 2 - 1; pointer.y = (e.clientY / vh) * 2 - 1;
    cur.tx = e.clientX; cur.ty = e.clientY;
    if (cursor) {
      cursor.classList.add('cursor--live');
      cursor.classList.toggle('cursor--hover', !!(e.target as Element)?.closest?.('a, button'));
    }
    if (!fine) return;
    for (const el of root.querySelectorAll<HTMLElement>('[data-magnetic]')) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = e.clientX - cx, dy = e.clientY - cy;
      const near = Math.abs(dx) < r.width / 2 + 40 && Math.abs(dy) < r.height / 2 + 40;
      el.style.transform = near ? `translate(${dx * 0.22}px, ${dy * 0.3}px)` : '';
    }
  };
  addEventListener('pointermove', onMove, { passive: true });
  if (fine) {
    cursor = document.createElement('div');
    cursor.className = 'cursor';
    cursor.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cursor);
    html.classList.add('has-cursor');
  }

  const counters = () => [...root.querySelectorAll<HTMLElement>('[data-count-to]')];
  let last = performance.now(), raf = 0, active = -1;
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    lenis?.raf(now);
    const y = scrollY;
    const p: Record<string, number> = {};
    chapters.forEach((c, i) => {
      const n = names[i]!;
      const span = Math.max(1, heights[n]! - vh);
      const pr = clamp01((y - tops[n]!) / span);
      const en = clamp01((y + vh - tops[n]!) / vh);
      p[n] = pr;
      c.style.setProperty('--p', pr.toFixed(4));
      c.style.setProperty('--e', en.toFixed(4));
    });
    // the chapter that owns the middle of the screen
    let a = 0;
    chapters.forEach((_, i) => { if (y + vh * 0.5 >= tops[names[i]!]!) a = i; });
    if (a !== active) {
      active = a;
      html.dataset.filmTone = chapters[a]!.dataset.tone ?? 'light';
      dots.forEach((d, i) => d.setAttribute('aria-current', String(i === a)));
    }
    const flow = root.querySelector<HTMLElement>('[data-chapter="flow"]');
    if (flow) flow.dataset.step = String(Math.min(3, Math.max(0, Math.floor(((p.flow ?? 0) - 0.08) / 0.78 * 4))));

    // the menu track slides sideways while its chapter is pinned
    const track = root.querySelector<HTMLElement>('[data-track]');
    if (track) {
      const shift = Math.max(0, track.scrollWidth - vw);
      const dir = html.dir === 'rtl' ? 1 : -1;
      track.style.transform = `translate3d(${dir * ease(p.menu ?? 0) * shift}px,0,0)`;
    }

    const locale = html.lang === 'fa' ? 'fa-IR' : 'en-US';
    for (const el of counters()) {
      const to = Number(el.dataset.countTo), d = Number(el.dataset.digits ?? 0);
      const k = ease(clamp01(((p.kitchen ?? 0) - 0.55) / 0.25));
      el.textContent = new Intl.NumberFormat(locale, { maximumFractionDigits: d, minimumFractionDigits: d }).format(to * k);
    }

    if (cursor) {
      cur.x += (cur.tx - cur.x) * 0.2; cur.y += (cur.ty - cur.y) * 0.2;
      cursor.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
    }

    scene?.frame({ scrollY: y, vh, vw, time: now / 1000, dt, tops, p, pointer, rtl: html.dir === 'rtl' });
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return {
    scrollTo(chapter) {
      const top = tops[chapter];
      if (top === undefined) return;
      if (lenis) lenis.scrollTo(top, { duration: 1.6 });
      else scrollTo({ top, behavior: q.ambient ? 'smooth' : 'auto' });
    },
    dispose() {
      cancelAnimationFrame(raf);
      lenis?.destroy();
      ro.disconnect(); io.disconnect(); mo.disconnect();
      removeEventListener('resize', measure);
      removeEventListener('pointermove', onMove);
      cursor?.remove();
      html.classList.remove('has-cursor');
      delete html.dataset.filmTone;
      scene?.dispose();
    },
  };
}
