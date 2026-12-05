import * as THREE from 'three';
import { bunBottomTexture, bunTopTexture, cheeseTexture, crustTexture, interiorTexture, lettuceTexture, noiseTexture, pattyTexture, rng, tomatoFaceTexture } from './textures.ts';
import { sliceLayout, stackLayout } from './motion.ts';

/* ------------------------------------------------------------------ steak */

const A = 0.44;  // half width of the cut face
const B = 0.27;  // half height
export const SLICES = 7;
export const SLICE_W = 0.2;

/** Cross-section of a roast: rounded top, flatter base (superellipse). */
function profile(n = 56): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    const ex = 2 / 2.4, ey = s >= 0 ? 2 / 2.2 : 2 / 4.2;
    const wobble = 1 + 0.035 * Math.sin(t * 3 + 0.7) + 0.02 * Math.sin(t * 7);
    pts.push([Math.sign(c) * Math.abs(c) ** ex * A * wobble, Math.sign(s) * Math.abs(s) ** ey * B * wobble]);
  }
  return pts;
}

/** Caps get UVs normalised to the face, so the interior texture lines up with the outline. */
const faceUV = {
  generateTopUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number) {
    const uv = (i: number) => new THREE.Vector2((v[i * 3]! + A) / (2 * A), (v[i * 3 + 1]! + B) / (2 * B));
    return [uv(a), uv(b), uv(c)];
  },
  generateSideWallUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number, d: number) {
    const p = (i: number) => [v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!] as const;
    const [ax, ay, az] = p(a), [bx, by, bz] = p(b), [cx, cy, cz] = p(c), [dx, dy, dz] = p(d);
    const s = 2.2;
    return Math.abs(ay - by) < Math.abs(ax - bx)
      ? [new THREE.Vector2(ax * s, 1 - az * s), new THREE.Vector2(bx * s, 1 - bz * s), new THREE.Vector2(cx * s, 1 - cz * s), new THREE.Vector2(dx * s, 1 - dz * s)]
      : [new THREE.Vector2(ay * s, 1 - az * s), new THREE.Vector2(by * s, 1 - bz * s), new THREE.Vector2(cy * s, 1 - cz * s), new THREE.Vector2(dy * s, 1 - dz * s)];
  },
};

export interface Steak { group: THREE.Group; slices: THREE.Mesh[]; setOpen(t: number): void }

export function makeSteak(): Steak {
  const pts = profile();
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const bevel = 0.008;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: SLICE_W - bevel * 2 - 0.004, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6, UVGenerator: faceUV,
  });
  geo.translate(0, 0, -(SLICE_W - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2); // extrude along X: back cap → -X, front cap → +X
  // split the caps group into back and front so the outer ends can be seared
  const caps = geo.groups.find((g) => g.materialIndex === 0)!;
  const half = caps.count / 2;
  const sides = geo.groups.filter((g) => g.materialIndex !== 0);
  geo.clearGroups();
  geo.addGroup(caps.start, half, 0);          // back cap
  geo.addGroup(caps.start + half, half, 1);   // front cap
  for (const s of sides) geo.addGroup(s.start, s.count, 2);
  geo.computeVertexNormals();

  const outline = (ctx: CanvasRenderingContext2D, S: number, inset: number) => {
    const k = 1 - inset * 2.2;
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const u = 0.5 + (x / (2 * A)) * k, v = 0.5 + (y / (2 * B)) * k;
      const px = u * S, py = (1 - v) * S;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    });
    ctx.closePath();
  };
  const crust = crustTexture();
  const crustMat = new THREE.MeshPhysicalMaterial({ color: '#a27766', map: crust, bumpMap: crust, bumpScale: 5, roughness: 0.48, clearcoat: 0.6, clearcoatRoughness: 0.3, sheen: 0.25, sheenColor: new THREE.Color('#8a3e1c') });
  const meatMat = new THREE.MeshPhysicalMaterial({ map: interiorTexture(outline), roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 });

  const group = new THREE.Group();
  const slices: THREE.Mesh[] = [];
  for (let i = 0; i < SLICES; i++) {
    const back = i === 0 ? crustMat : meatMat;
    const front = i === SLICES - 1 ? crustMat : meatMat;
    const m = new THREE.Mesh(geo, [back, front, crustMat]);
    m.castShadow = true; m.receiveShadow = true;
    const e = (i - (SLICES - 1) / 2) / ((SLICES - 1) / 2);
    const taper = 1 - 0.13 * e * e;
    m.scale.set(1, taper * (1 + 0.025 * Math.sin(i * 2.1)), taper);
    m.userData.taper = taper;
    slices.push(m); group.add(m);
  }
  const setOpen = (t: number) => {
    sliceLayout(SLICES, SLICE_W, t).forEach((p, i) => {
      const m = slices[i]!;
      m.position.x = p.x;
      m.rotation.y = p.rotY;
      // slices settle and tip a little as they fall open
      m.rotation.z = -Math.sign(p.x) * Math.min(1, Math.abs(p.x)) * 0.25 * t;
      // tapered slices still sit on the same board
      m.position.y = -B * (1 - (m.userData.taper as number)) - 0.03 * t * Math.abs(i - (SLICES - 1) / 2);
    });
  };
  setOpen(0);
  return { group, slices, setOpen };
}

/* ------------------------------------------------------------------ stone slab */

export function makeSlab(): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(0.98, 1.06, 0.16, 15, 1);
  const r = rng(5);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const jitter = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.atan2(z, x).toFixed(2)}`;
    if (!jitter.has(key)) jitter.set(key, 0.93 + r() * 0.12);
    const j = Math.hypot(x, z) > 0.01 ? jitter.get(key)! : 1;
    pos.setXYZ(i, x * j * 1.3, y, z * j);
  }
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const tex = noiseTexture(9, '#1f1f21', ['#2c2c2f', '#141415', '#36363a', '#19191b'], 2600, 3);
  const m = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.02, flatShading: true }));
  m.receiveShadow = true; m.castShadow = true;
  return m;
}

/* ------------------------------------------------------------------ knife */

export function makeKnife(): THREE.Group {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(1.05, 0);
  s.quadraticCurveTo(1.38, 0.02, 1.5, 0.2);   // tip
  s.lineTo(1.05, 0.24);
  s.lineTo(0, 0.25);
  s.closePath();
  const blade = new THREE.Mesh(
    new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.006, bevelSegments: 2 }),
    new THREE.MeshStandardMaterial({ color: '#dfe3e6', metalness: 1, roughness: 0.16, envMapIntensity: 1.6 }),
  );
  blade.geometry.translate(0, 0, -0.006);
  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.13, 0.07, 1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#2a170d', roughness: 0.55 }),
  );
  handle.position.set(-0.31, 0.12, 0);
  const rivetMat = new THREE.MeshStandardMaterial({ color: '#d6b25e', metalness: 1, roughness: 0.25 });
  for (const x of [-0.19, 0, 0.19]) {
    const rv = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 12), rivetMat);
    rv.rotation.x = Math.PI / 2; rv.position.set(x, 0, 0);
    handle.add(rv);
  }
  const g = new THREE.Group();
  g.add(blade, handle);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  return g;
}

/* ------------------------------------------------------------------ burger */

/** Rounds a coarse profile into a smooth curve (more points, same ends) for the lathe. */
function smoothProfile(pts: [number, number][]): THREE.Vector2[] {
  const curve = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return curve.getPoints(pts.length * 8);
}

function lathe(profilePts: [number, number][], h: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.LatheGeometry(smoothProfile(profilePts), 96);
  geo.translate(0, -h / 2, 0);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export interface Burger { group: THREE.Group; layers: THREE.Object3D[]; setOpen(t: number, time: number): void }

export function makeBurger(): Burger {
  const bunMat = (map: THREE.Texture) => new THREE.MeshPhysicalMaterial({
    map, bumpMap: map, bumpScale: 0.8, roughness: 0.58, clearcoat: 0.3, clearcoatRoughness: 0.42, envMapIntensity: 0.7,
    sheen: 0.15, sheenRoughness: 0.7, sheenColor: new THREE.Color('#e0a860'),
  });

  const heights = [0.27, 0.3, 0.05, 0.09, 0.08, 0.57];

  const bottom = lathe([[0, 0], [0.86, 0], [0.95, 0.04], [0.99, 0.13], [0.95, 0.23], [0.82, 0.27], [0, 0.27]], heights[0]!, bunMat(bunBottomTexture()));

  const pattyTex = pattyTexture();
  pattyTex.repeat.set(3, 1);
  const patty = lathe([[0, 0], [0.3, 0], [0.6, 0], [0.9, 0], [1.0, 0.05], [1.03, 0.15], [0.99, 0.25], [0.9, 0.3], [0.6, 0.302], [0.3, 0.303], [0, 0.3]], heights[1]!,
    new THREE.MeshPhysicalMaterial({ map: pattyTex, bumpMap: pattyTex, bumpScale: 4, roughness: 0.62, clearcoat: 0.55, clearcoatRoughness: 0.28 }));

  // cheese: a square slice laid diagonally whose corners melt down over the patty
  const cg = new THREE.PlaneGeometry(1.72, 1.72, 32, 32);
  cg.rotateX(-Math.PI / 2); cg.rotateY(Math.PI / 4);
  const cp = cg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cp.count; i++) {
    const d = Math.hypot(cp.getX(i), cp.getZ(i));
    if (d > 0.8) cp.setY(i, -((d - 0.8) ** 2) * 0.55 - (d - 0.8) * 0.08);
  }
  cg.computeVertexNormals();
  const cheese = new THREE.Mesh(cg, new THREE.MeshPhysicalMaterial({ map: cheeseTexture(), roughness: 0.4, clearcoat: 0.25, clearcoatRoughness: 0.35, envMapIntensity: 0.6, emissive: '#7a3800', emissiveIntensity: 0.12, side: THREE.DoubleSide }));
  cheese.castShadow = true; cheese.receiveShadow = true;

  // lettuce: frilly disc
  const lg = new THREE.RingGeometry(0.001, 1.16, 192, 16);
  lg.rotateX(-Math.PI / 2);
  const lp = lg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i), z = lp.getZ(i);
    const d = Math.hypot(x, z) / 1.16, a = Math.atan2(z, x);
    const rr = 1 + 0.07 * Math.sin(a * 11) * d ** 3;
    lp.setXYZ(i, x * rr, (Math.sin(a * 9) * 0.06 + Math.sin(a * 23) * 0.025) * d ** 2, z * rr);
  }
  lg.computeVertexNormals();
  const lettuceTex = lettuceTexture();
  const lettuce = new THREE.Mesh(lg, new THREE.MeshPhysicalMaterial({ map: lettuceTex, bumpMap: lettuceTex, bumpScale: 1.2, roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.4, envMapIntensity: 0.6, side: THREE.DoubleSide }));
  lettuce.castShadow = true; lettuce.receiveShadow = true;

  // tomato: three slices
  const tomato = new THREE.Group();
  const tomatoMat = new THREE.MeshPhysicalMaterial({ color: '#d33a2c', roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.1, transmission: 0.05 });
  const tomatoCore = new THREE.MeshPhysicalMaterial({ map: tomatoFaceTexture(), color: '#a8a8a8', roughness: 0.6, specularIntensity: 0.35, envMapIntensity: 0.35 });
  for (const [x, z] of [[-0.42, 0.2], [0.45, 0.12], [0, -0.45]] as const) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.1, 64), [tomatoMat, tomatoCore, tomatoCore]);
    t.position.set(x, 0, z); t.castShadow = true;
    tomato.add(t);
  }

  const top = lathe([[0, 0], [0.92, 0], [0.99, 0.05], [0.99, 0.18], [0.88, 0.36], [0.64, 0.49], [0.33, 0.56], [0, 0.57]], heights[5]!, bunMat(bunTopTexture()));
  // sesame on the crown
  const SEEDS = 150;
  const seeds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshPhysicalMaterial({ color: '#f5e3b8', roughness: 0.45, clearcoat: 0.4 }), SEEDS);
  const r = rng(77), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < SEEDS; i++) {
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.82;
    const y = 0.57 * Math.sqrt(Math.max(0, 1 - (rr / 0.99) ** 2)) - heights[5]! / 2;
    const n = new THREE.Vector3(Math.cos(a) * rr, 0.6, Math.sin(a) * rr).normalize();
    q.setFromUnitVectors(up, n).multiply(new THREE.Quaternion().setFromAxisAngle(up, r() * Math.PI));
    m4.compose(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr), q, new THREE.Vector3(0.03, 0.011, 0.018));
    seeds.setMatrixAt(i, m4);
  }
  top.add(seeds);

  const layers: THREE.Object3D[] = [bottom, patty, cheese, lettuce, tomato, top];
  const group = new THREE.Group();
  layers.forEach((l) => group.add(l));
  const setOpen = (t: number, time: number) => {
    const ys = stackLayout(heights, t, 0.42);
    layers.forEach((l, i) => {
      l.position.y = ys[i]!;
      // each layer turns a little on its own as it floats apart
      l.rotation.y = t * (i - 2.5) * 0.35 + Math.sin(time * 0.6 + i) * 0.05 * t;
      l.rotation.z = Math.sin(time * 0.5 + i * 1.7) * 0.05 * t;
    });
  };
  setOpen(0, 0);
  return { group, layers, setOpen };
}

/* ------------------------------------------------------------------ gold leaf */

export interface Flakes { mesh: THREE.InstancedMesh; update(dt: number, speed: number, burst: number): void }

export function makeFlakes(count: number): Flakes {
  const r = rng(3);
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, rr = 0.55 + r() * 0.5;
    if (i) s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const geo = new THREE.ShapeGeometry(s);
  const mat = new THREE.MeshStandardMaterial({ color: '#e2bd68', metalness: 1, roughness: 0.25, side: THREE.DoubleSide, envMapIntensity: 1.8, emissive: '#6b4a12', emissiveIntensity: 0.55 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  const P = Array.from({ length: count }, () => ({
    p: new THREE.Vector3((r() - 0.5) * 9, (r() - 0.5) * 6, -2.5 + r() * 4.5),
    v: 0.12 + r() * 0.3,
    e: new THREE.Euler(r() * 6, r() * 6, r() * 6),
    w: new THREE.Vector3((r() - 0.5) * 2, (r() - 0.5) * 2, (r() - 0.5) * 2),
    s: 0.025 + r() ** 2 * 0.07,
    ph: r() * 10,
  }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let time = 0;
  const update = (dt: number, speed: number, burst: number) => {
    time += dt;
    for (let i = 0; i < count; i++) {
      const f = P[i]!;
      f.p.y -= f.v * dt * speed * (1 + burst * 4);
      f.p.x += Math.sin(time * 0.7 + f.ph) * 0.002 * speed + (f.p.x >= 0 ? 1 : -1) * burst * dt * 0.8;
      f.e.x += f.w.x * dt * speed; f.e.y += f.w.y * dt * speed; f.e.z += f.w.z * dt * speed;
      if (f.p.y < -3.2) { f.p.y = 3.2; f.p.x = (r() - 0.5) * 9; }
      if (Math.abs(f.p.x) > 5) f.p.x = -Math.sign(f.p.x) * 4.9;
      q.setFromEuler(f.e);
      m4.compose(f.p, q, sc.setScalar(f.s));
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0, 0, 0);
  return { mesh, update };
}
