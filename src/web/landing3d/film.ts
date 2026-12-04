import type { Quality } from './motion.ts';
import { startStage, type Stage } from './stage.ts';

/** Entry point, loaded lazily by the landing page. three.js is only fetched when WebGL is used. */
export async function startFilm(root: HTMLElement, q: Quality): Promise<Stage> {
  const html = document.documentElement;
  let scene: Awaited<ReturnType<typeof import('./scene.ts')['createScene']>> | null = null;
  if (q.mode !== 'static') {
    const host = root.querySelector<HTMLElement>('.film-stage');
    if (host) {
      const { createScene } = await import('./scene.ts');
      scene = createScene(host, q);
    }
  }
  const stage = startStage(root, q, scene && {
    resize: scene.resize,
    dispose: scene.dispose,
    frame(f) {
      scene!.frame(f);
      if (html.dataset.filmReady !== 'true') {
        html.dataset.filmReady = 'true';
        html.dataset.filmTriangles = String(scene!.triangles());
      }
    },
  });
  if (!scene) html.dataset.filmReady = 'true';
  return {
    scrollTo: stage.scrollTo,
    dispose() { stage.dispose(); delete html.dataset.filmReady; delete html.dataset.filmTriangles; },
  };
}
