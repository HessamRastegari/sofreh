import { useEffect, useRef } from 'react';

/**
 * Drifting gold-leaf flakes, as in the reference film. Canvas-based (one
 * draw call per flake, ~10–20 flakes, spread over the whole section), paused when off-screen or when the user
 * prefers reduced motion — decoration must never cost the guest battery.
 */
export function GoldFlakes({ count = 16, className = 'gold-flakes' }: { count?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, raf = 0, visible = true;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const flakes = Array.from({ length: count }, () => spawn(true));
    function spawn(anywhere: boolean) {
      return {
        x: Math.random() * w, y: anywhere ? Math.random() * h : -20,
        s: 2.5 + Math.random() * 6, vy: 0.15 + Math.random() * 0.45, vx: (Math.random() - 0.5) * 0.3,
        a: Math.random() * Math.PI * 2, va: (Math.random() - 0.5) * 0.03, flip: Math.random() * Math.PI * 2, vf: 0.01 + Math.random() * 0.03,
        pts: Array.from({ length: 5 }, (_, i) => { const ang = (i / 5) * Math.PI * 2; const r = 0.55 + Math.random() * 0.5; return [Math.cos(ang) * r, Math.sin(ang) * r] as const; }),
      };
    }
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        if (!reduce) { f.y += f.vy; f.x += f.vx + Math.sin(f.flip) * 0.2; f.a += f.va; f.flip += f.vf; }
        if (f.y > h + 20) Object.assign(f, spawn(false));
        const sx = Math.cos(f.flip);
        ctx.save();
        ctx.translate(f.x, f.y); ctx.rotate(f.a); ctx.scale(f.s * (0.35 + Math.abs(sx) * 0.65), f.s);
        const g = ctx.createLinearGradient(-1, -1, 1, 1);
        const light = (0.55 + 0.45 * Math.abs(sx)) * 0.85;
        g.addColorStop(0, `rgba(250, 230, 170, ${0.9 * light})`);
        g.addColorStop(0.5, `rgba(212, 175, 95, ${0.95 * light})`);
        g.addColorStop(1, `rgba(150, 110, 45, ${0.9 * light})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        f.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      if (!reduce && visible) raf = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible) raf = requestAnimationFrame(draw);
    });
    io.observe(canvas);
    window.addEventListener('resize', resize);
    draw();
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener('resize', resize); };
  }, [count]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
