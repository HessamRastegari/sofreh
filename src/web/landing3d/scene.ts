import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTrack, sample, type Pose, type Quality } from './motion.ts';
import { makeBurger, makeFlakes, makeKnife, makeSlab, makeSteak, SLICE_W, SLICES } from './models.ts';
import type { FrameInfo, SceneLike } from './stage.ts';

/**
 * Choreography: poses keyed to scroll positions, written as
 * [chapter, vh from that chapter's top]. Chapter heights live in landing.css;
 * a chapter's sticky stage ends at (height - 100vh).
 * x is written for left-to-right and mirrored in Persian.
 */
type K = [chapter: string, vh: number, pose: Partial<Pose>];

const STEAK_DEFAULTS: Pose = { x: 0, y: -0.38, z: 0, rx: 0.34, ry: -0.6, s: 1, open: 0, knife: 0, slab: 1, vis: 1, my: 0.15, ms: 0.62 };
const STEAK: K[] = [
  ['table', 0, {}],
  ['table', 110, { y: -0.2, z: 0.9, rx: 0.22, ry: 0.5, s: 1.05 }],
  ['flow', -100, { ry: 0.6 }],
  ['flow', -30, { x: -3.4, y: 1.9, z: -0.6, ry: 1.9, s: 0.85, vis: 1 }],
  ['flow', -25, { vis: 0 }],
  ['kitchen', -101, { x: 0, y: -3.3, z: 0.4, rx: 0.3, ry: -0.7, s: 1.15, slab: 0, vis: 0, my: 0, ms: 0.5 }],
  ['kitchen', -100, { vis: 1 }],
  ['kitchen', -10, { y: -0.12, ry: -0.8 }],
  ['kitchen', 30, { knife: 0 }],
  ['kitchen', 170, { knife: 1, ry: -0.6 }],
  ['kitchen', 250, { open: 1, ry: 0.38, rx: 0.2, y: -0.05 }],
  ['kitchen', 280, {}],
  ['menu', -40, { y: 3, ry: 1.1, open: 0.6, vis: 1 }],
  ['menu', -35, { vis: 0 }],
  ['houses', -101, { x: 1.7, y: -3.2, z: 0, open: 0.18, ry: -0.9, rx: 0.32, s: 0.9, slab: 1, vis: 0, my: 1.45, ms: 0.5 }],
  ['houses', -100, { vis: 1 }],
  ['houses', 0, { y: -0.12, ry: -0.3 }],
  ['houses', 60, { ry: 0.35 }],
];

const BURGER_DEFAULTS: Pose = { x: 1.4, y: -3.6, z: 0, rx: 0.28, ry: 0, s: 0.92, open: 0, my: 0.8, ms: 0.62 };
const BURGER: K[] = [
  ['flow', -100, {}],
  ['flow', 0, { y: -0.05, ry: -0.5 }],
  ['flow', 60, { open: 0.08 }],
  ['flow', 250, { open: 1, ry: 2.2, s: 0.86 }],
  ['flow', 320, { ry: 2.7 }],
  ['kitchen', -100, {}],
  ['kitchen', -30, { y: 3.6, open: 0.35, ry: 3.4 }],
];

export function createScene(host: HTMLElement, q: Quality): SceneLike & { triangles(): number } {
  const renderer = new THREE.WebGLRenderer({ antialias: q.mode === 'full', alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(q.dpr);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.className = 'film-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  camera.position.set(0, 0.55, 6.4);

  const key = new THREE.DirectionalLight('#fff0d8', 2.6);
  key.position.set(3, 5, 4);
  key.castShadow = q.shadows;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 15 });
  key.shadow.bias = -0.0004;
  key.shadow.radius = 6;
  const rim = new THREE.DirectionalLight('#ffd08a', 2.0);
  rim.position.set(-4, 2.5, -4);
  const fill = new THREE.HemisphereLight('#fff8ee', '#3a2a1a', 0.55);
  scene.add(key, rim, fill);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.92;
  ground.receiveShadow = true;
  scene.add(ground);

  const steak = makeSteak();
  const slab = makeSlab();
  const knife = makeKnife();
  knife.rotation.y = Math.PI / 2;
  knife.scale.setScalar(1.3);
  const steakRoot = new THREE.Group();
  const slabHolder = new THREE.Group();
  slabHolder.add(slab);
  slab.position.y = -0.355;
  steakRoot.add(steak.group, slabHolder, knife);
  scene.add(steakRoot);

  const burger = makeBurger();
  const burgerRoot = new THREE.Group();
  burgerRoot.add(burger.group);
  scene.add(burgerRoot);

  const flakes = makeFlakes(q.flakes);
  scene.add(flakes.mesh);

  let steakTrack = buildTrack([], STEAK_DEFAULTS), burgerTrack = buildTrack([], BURGER_DEFAULTS);
  let builtFor = '';
  const absolute = (keys: K[], f: FrameInfo) => keys.map(([ch, vh, v]) => ({ at: (f.tops[ch] ?? 0) + (vh * f.vh) / 100, v }));

  // smoothed poses: scroll sets the target, the scene glides to it
  let sPose: Pose | null = null, bPose: Pose | null = null, lastOpen = 0;
  const glide = (cur: Pose | null, target: Pose, k: number): Pose => {
    // hidden keys teleport: never glide across the screen while invisible
    if (!cur || target.vis === 0) return { ...target };
    for (const n of Object.keys(target)) cur[n] = n === 'vis' ? target[n]! : cur[n]! + (target[n]! - cur[n]!) * k;
    return cur;
  };
  const cam = { x: 0, y: 0 };
  let tris = 0;

  const place = (root: THREE.Object3D, p: Pose, side: number, mobile: boolean, sway: number) => {
    root.position.set(p.x! * side * (mobile ? 0.12 : 1), p.y! + (mobile ? p.my! : 0), p.z!);
    root.rotation.set(p.rx!, p.ry! * side + sway, 0);
    root.scale.setScalar(p.s! * (mobile ? p.ms! : 1));
  };

  return {
    resize(w, h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = camera.aspect < 0.9 ? 46 : 35;
      camera.updateProjectionMatrix();
      builtFor = '';
    },
    frame(f) {
      const sig = JSON.stringify(f.tops) + f.vh;
      if (sig !== builtFor) {
        steakTrack = buildTrack(absolute(STEAK, f), STEAK_DEFAULTS);
        burgerTrack = buildTrack(absolute(BURGER, f), BURGER_DEFAULTS);
        builtFor = sig;
      }
      const k = q.ambient ? 1 - Math.pow(0.0009, f.dt) : 1;
      sPose = glide(sPose, sample(steakTrack, f.scrollY), k);
      bPose = glide(bPose, sample(burgerTrack, f.scrollY), k);
      const side = f.rtl ? -1 : 1;
      const mobile = f.vw / f.vh < 0.8;
      const sway = q.ambient ? Math.sin(f.time * 0.35) * 0.08 : 0;

      // steak, slab and knife
      steakRoot.visible = sPose.vis! > 0.5 && Math.abs(sPose.y!) < 3.1;
      place(steakRoot, sPose, side, mobile, sway);
      steak.setOpen(sPose.open!);
      const slabK = sPose.slab!;
      slabHolder.visible = slabK > 0.02;
      slabHolder.position.y = (1 - slabK) * -1.4;
      slabHolder.scale.setScalar(0.4 + 0.6 * slabK);

      const kn = sPose.knife!;
      knife.visible = kn > 0.004 && kn < 0.996;
      if (knife.visible) {
        const cuts = SLICES - 1, c = Math.min(cuts - 1, Math.floor(kn * cuts)), u = kn * cuts - c;
        const boundary = (c + 1 - SLICES / 2) * SLICE_W;
        knife.position.set(boundary, 0.95 - Math.sin(u * Math.PI) * 1.2, 0.75 + Math.cos(u * Math.PI * 2) * 0.12);
        knife.rotation.z = -0.15 + Math.sin(u * Math.PI) * 0.1;
        steak.setOpen(Math.max(sPose.open!, (c + u) / cuts * 0.12));
      }

      // burger
      burgerRoot.visible = Math.abs(bPose.y!) < 3.3;
      place(burgerRoot, bPose, side, mobile, sway);
      burger.setOpen(bPose.open!, q.ambient ? f.time : 0);

      // gold leaf: drifts always, scatters while the knife works
      const burst = Math.min(1.5, Math.abs(sPose.open! - lastOpen) / Math.max(f.dt, 1e-3) * 0.9) + (knife.visible ? 0.25 : 0);
      lastOpen = sPose.open!;
      flakes.update(f.dt, q.ambient ? 1 : 0, burst);

      // a little parallax from the pointer
      cam.x += (f.pointer.x * 0.28 - cam.x) * 0.05;
      cam.y += (-f.pointer.y * 0.16 - cam.y) * 0.05;
      camera.position.set(cam.x, 0.55 + cam.y, 6.4);
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
      tris = renderer.info.render.triangles;
    },
    triangles: () => tris,
    dispose() {
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
      });
      env.dispose(); pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
