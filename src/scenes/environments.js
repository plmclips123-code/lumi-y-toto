import * as THREE from 'three';
import { PALETTE, clay, glossy, glow, bubbleFilm, radialTexture } from './materials.js';
import { add, group, sphere, capsule, rbox, box, cylinder, cone, torus, plane, starMesh } from './primitives.js';
import { mulberry32 } from './particles.js';

const TAU = Math.PI * 2;
const PI = Math.PI;

/* -------------------------------------------------------------------------- */
/*  Small helpers                                                              */
/* -------------------------------------------------------------------------- */
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function halo(parent, x, y, z, size, color = 'rgba(255,244,200,0.9)', opacity = 0.8) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: radialTexture(color, 'rgba(255,255,255,0)', 128),
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
  );
  s.position.set(x, y, z);
  s.scale.set(size, size, 1);
  parent.add(s);
  return s;
}

function flatCircle(radius, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(radius, opts.seg ?? 48), material);
  m.receiveShadow = opts.receive ?? true;
  m.castShadow = false;
  m.rotation.x = -PI / 2;
  if (opts.pos) m.position.set(...opts.pos);
  return m;
}

/* -------------------------------------------------------------------------- */
/*  Shared garden pieces                                                       */
/* -------------------------------------------------------------------------- */
function addFlower(parent, x, z, colorHex, scale = 1, height = 0.42) {
  const g = group('flower', [x, 0, z]);
  const stem = clay(PALETTE.leafDeep, { roughness: 0.6 });
  const leaf = clay(PALETTE.leaf, { roughness: 0.55 });
  add(g, capsule(0.026 * scale, height * scale, stem, { radialSeg: 10 }), [0, height * 0.5 * scale, 0]);
  add(g, sphere(0.08 * scale, leaf, { scale: [1.6, 0.45, 0.8], seg: 16 }), [0.075 * scale, height * 0.42 * scale, 0.01], [0, 0, 0.55]);
  add(g, sphere(0.08 * scale, leaf, { scale: [1.6, 0.45, 0.8], seg: 16 }), [-0.075 * scale, height * 0.32 * scale, 0.01], [0, 0, -0.55]);
  const cy = height * scale;
  const petal = clay(colorHex, { roughness: 0.5, sheen: 0.5 });
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    add(g, sphere(0.088 * scale, petal, { scale: [1, 0.72, 0.8], seg: 16 }), [Math.cos(a) * 0.118 * scale, cy + Math.sin(a) * 0.118 * scale, 0.02]);
  }
  add(g, sphere(0.078 * scale, glossy(0xffd447, { roughness: 0.35 }), { scale: [1, 1, 0.62], seg: 18 }), [0, cy, 0.075]);
  parent.add(g);
  return g;
}

function addBush(parent, x, z, scale, colorA = PALETTE.grassDeep, colorB = 0x86ddb0) {
  const g = group('bush', [x, 0, z]);
  g.scale.setScalar(scale);
  const a = clay(colorA, { roughness: 0.62 });
  const b = clay(colorB, { roughness: 0.6 });
  add(g, sphere(0.6, a, { seg: 24 }), [0, 0.44, 0]);
  add(g, sphere(0.46, b, { seg: 22 }), [-0.48, 0.34, 0.06]);
  add(g, sphere(0.44, a, { seg: 22 }), [0.5, 0.33, 0.02]);
  add(g, sphere(0.34, b, { seg: 20 }), [0.1, 0.74, -0.04]);
  parent.add(g);
  return g;
}

function addTree(parent, x, z, scale = 1, tone = 0) {
  const g = group('tree', [x, 0, z]);
  g.scale.setScalar(scale);
  const trunk = clay(PALETTE.brownLight, { roughness: 0.68 });
  add(g, capsule(0.24, 1.85, trunk, { radialSeg: 18 }), [0, 1.05, 0], [0, 0, 0.04]);
  add(g, capsule(0.11, 0.75, trunk, { radialSeg: 14 }), [0.42, 1.75, 0], [0, 0, -0.75]);
  add(g, torus(0.3, 0.085, trunk, { radialSeg: 10 }), [0, 0.15, 0], [PI / 2, 0, 0]);
  const leafA = clay(tone ? 0x7fdcae : PALETTE.grassDeep, { roughness: 0.58 });
  const leafB = clay(tone ? 0xa9efc8 : 0x8ce0b4, { roughness: 0.56 });
  add(g, sphere(1.12, leafA, { seg: 28, scale: [1, 0.94, 1] }), [0, 2.7, 0]);
  add(g, sphere(0.86, leafB, { seg: 24 }), [-0.74, 2.32, 0.1]);
  add(g, sphere(0.82, leafA, { seg: 24 }), [0.76, 2.4, -0.05]);
  add(g, sphere(0.76, leafB, { seg: 24 }), [0.14, 3.34, -0.08]);
  add(g, sphere(0.62, leafA, { seg: 22, scale: [1, 0.9, 0.9] }), [-0.36, 2.92, 0.56]);
  const fruitMat = glossy(tone ? PALETTE.sun : PALETTE.coral, { roughness: 0.3 });
  const fruits = [[-0.55, 2.62, 0.86], [0.52, 2.92, 0.78], [0.08, 2.24, 1.02], [0.92, 2.3, 0.48], [-0.95, 2.1, 0.52]];
  fruits.forEach(([fx, fy, fz]) => add(g, sphere(0.105, fruitMat, { seg: 18 }), [fx, fy, fz]));
  parent.add(g);
  return g;
}

function addButterfly(parent, colorHex, phase = 0) {
  const g = group('butterfly');
  const body = clay(0x5a3a4f, { roughness: 0.6 });
  const wingMat = clay(colorHex, { roughness: 0.45, sheen: 0.6 });
  const wingMat2 = clay(0xfff4e2, { roughness: 0.5 });
  add(g, capsule(0.035, 0.14, body, { radialSeg: 10 }), [0, 0, 0], [0, 0, PI / 2]);
  const wl = group('wl');
  const wr = group('wr');
  for (const [grp, s] of [[wl, -1], [wr, 1]]) {
    add(grp, sphere(0.15, wingMat, { scale: [1.1, 0.95, 0.16], seg: 16, cast: false }), [s * 0.15, 0.04, 0], [0.25, 0, s * 0.35]);
    add(grp, sphere(0.1, wingMat2, { scale: [1.0, 0.9, 0.14], seg: 14, cast: false }), [s * 0.105, -0.075, 0], [0.2, 0, s * 0.15]);
    g.add(grp);
  }
  g.userData = { wl, wr, colorHex, phase };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  parent.add(g);
  return g;
}

function animateButterflies(list, t) {
  for (const b of list) {
    const { wl, wr, phase } = b.userData;
    const flap = Math.sin(t * 18 + phase) * 0.85;
    wl.rotation.y = 0.35 + Math.max(0, flap) * 0.9 + 0.35;
    wr.rotation.y = -0.35 - Math.max(0, flap) * 0.9 - 0.35;
    b.position.x += Math.sin(t * 0.7 + phase) * 0.0018;
    b.position.y += Math.cos(t * 1.1 + phase) * 0.0014;
    b.rotation.z = Math.sin(t * 0.9 + phase) * 0.14;
  }
}

function addSun(parent, x, y, z, radius = 0.95, withFace = true) {
  const g = group('sun', [x, y, z]);
  const sunMat = glow(0xffd35c, 1.35, { roughness: 0.4 });
  add(g, sphere(radius, sunMat, { seg: 28, cast: false }), [0, 0, 0]);
  halo(g, 0, 0, 0.2, radius * 4.6, 'rgba(255,238,180,0.95)', 0.55);
  const rays = group('rays');
  const rayMat = clay(0xffcf5a, { roughness: 0.5, emissive: 0xffb830, emissiveIntensity: 0.35 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const r = radius * (i % 2 === 0 ? 1.5 : 1.38);
    add(rays, capsule(radius * 0.085, radius * (i % 2 === 0 ? 0.32 : 0.2), rayMat, { radialSeg: 10, cast: false }), [Math.cos(a) * r, Math.sin(a) * r, -0.05], [0, 0, a - PI / 2]);
  }
  g.add(rays);
  if (withFace) {
    const faceMat = glossy(0x4a2a33, { roughness: 0.1 });
    for (const s of [-1, 1]) {
      add(g, sphere(radius * 0.09, faceMat, { scale: [1, 1.25, 0.5], cast: false }), [s * radius * 0.3, radius * 0.12, radius * 0.9]);
      add(g, sphere(radius * 0.14, clay(0xff9aa9, { roughness: 0.8, transparent: true, opacity: 0.6 }), { scale: [1.2, 0.75, 0.3], cast: false }), [s * radius * 0.52, -radius * 0.2, radius * 0.78]);
    }
    const smile = torus(radius * 0.26, radius * 0.045, faceMat, { arc: PI, radialSeg: 8, cast: false });
    add(g, smile, [0, -radius * 0.08, radius * 0.9], [0, 0, PI]);
  }
  parent.add(g);
  return { group: g, rays };
}

function addCloud(parent, x, y, z, scale, color = 0xffffff, opacity = 1, puffs) {
  const g = group('cloud', [x, y, z]);
  g.scale.setScalar(scale);
  const mat = clay(color, { roughness: 0.8, clearcoat: 0.02, sheen: 0.55, transparent: opacity < 1, opacity });
  const list = puffs ?? [
    [0, 0, 0, 1.0],
    [-0.95, -0.12, 0.05, 0.72],
    [0.95, -0.1, 0.0, 0.76],
    [-0.45, 0.42, 0.05, 0.7],
    [0.5, 0.36, 0.0, 0.66],
    [1.6, -0.22, 0.1, 0.5],
    [-1.6, -0.24, 0.08, 0.48],
  ];
  for (const [px, py, pz, r] of list) {
    add(g, sphere(r, mat, { seg: 22, scale: [1, 0.82, 0.85], cast: false, receive: false }), [px, py, pz]);
  }
  parent.add(g);
  return g;
}

function addRainbow(parent, cx, cy, cz, radius, tube = 0.2, opacity = 0.92, startAngle = 0) {
  const colors = [0xff7d92, 0xffa45c, 0xffd75e, 0x7fe0a2, 0x6fc3ff, 0xa68bf5];
  const g = group('rainbow', [cx, cy, cz]);
  colors.forEach((c, i) => {
    const r = radius - i * tube * 2.05;
    const mat = new THREE.MeshStandardMaterial({
      color: c,
      emissive: c,
      emissiveIntensity: 0.18,
      roughness: 0.6,
      transparent: opacity < 1,
      opacity,
      fog: false,
    });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 64, PI), mat);
    arc.rotation.z = startAngle;
    arc.castShadow = false;
    arc.receiveShadow = false;
    g.add(arc);
  });
  parent.add(g);
  return g;
}

function addBunting(parent, x0, y0, z0, x1, y1, z1, sag, count, colors, size = 1, faceZ = true) {
  const g = group('bunting');
  const shape = new THREE.Shape();
  shape.moveTo(-0.2 * size, 0);
  shape.lineTo(0.2 * size, 0);
  shape.lineTo(0, -0.46 * size);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const stringMat = new THREE.MeshStandardMaterial({ color: 0xfff4e2, roughness: 0.8 });
  // string as a thin tube following the catenary
  const pts = [];
  for (let i = 0; i <= 28; i++) {
    const u = i / 28;
    pts.push(new THREE.Vector3(
      THREE.MathUtils.lerp(x0, x1, u),
      THREE.MathUtils.lerp(y0, y1, u) - Math.sin(u * PI) * sag,
      THREE.MathUtils.lerp(z0, z1, u)
    ));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.018, 6, false), stringMat);
  g.add(tube);
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const x = THREE.MathUtils.lerp(x0, x1, u);
    const y = THREE.MathUtils.lerp(y0, y1, u) - Math.sin(u * PI) * sag;
    const z = THREE.MathUtils.lerp(z0, z1, u);
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.6, side: THREE.DoubleSide })
    );
    m.position.set(x, y, z + (faceZ ? 0.02 : 0));
    m.castShadow = false;
    if (!faceZ) m.rotation.y = PI / 2;
    m.userData.phase = i * 0.7;
    m.userData.baseRotZ = (u - 0.5) * -0.25;
    g.add(m);
  }
  parent.add(g);
  return g;
}

function addFence(parent, x0, x1, z, y = 0, height = 0.9, step = 0.52) {
  const g = group('fence');
  const white = clay(0xfffaf0, { roughness: 0.55, clearcoat: 0.25 });
  const railMat = clay(0xfff2e2, { roughness: 0.6 });
  const capMat = glossy(0xffd0dd, { roughness: 0.3 });
  for (let x = x0; x <= x1 + 0.001; x += step) {
    add(g, rbox(0.17, height, 0.075, 0.035, white), [x, y + height / 2, z]);
    add(g, sphere(0.095, white, { seg: 16, scale: [1, 0.9, 0.5] }), [x, y + height + 0.02, z]);
    add(g, sphere(0.042, capMat, { seg: 12, scale: [1, 1, 0.55] }), [x, y + height + 0.085, z + 0.01]);
  }
  const len = x1 - x0;
  for (const ry of [0.3, 0.62]) {
    add(g, rbox(len + 0.3, 0.085, 0.06, 0.03, railMat), [(x0 + x1) / 2, y + height * ry, z - 0.05]);
  }
  parent.add(g);
  return g;
}

/* -------------------------------------------------------------------------- */
/*  GARDEN (Intro, Verse 1, Chorus 1 — and festive variant for the finale)     */
/* -------------------------------------------------------------------------- */
function buildGarden({ festive = false } = {}) {
  const g = group(festive ? 'FinaleGarden' : 'Garden');
  const rnd = mulberry32(festive ? 404 : 101);
  const dynamic = {};

  // Lawn with rolling hills at the back
  const grassMat = clay(festive ? 0xa6e8b4 : PALETTE.grass, { roughness: 0.78, clearcoat: 0.04, sheen: 0.4 });
  const ground = plane(70, 52, grassMat, { rot: [-PI / 2, 0, 0], pos: [0, 0, -8] });
  ground.receiveShadow = true;
  g.add(ground);
  // soft lawn patches (subtle colour variation)
  const patchMat = new THREE.MeshStandardMaterial({ color: festive ? 0x92dca8 : 0x90dfb0, roughness: 0.85 });
  for (const [px, pz, sx, sz] of [[-3.6, 1.8, 2.4, 1.0], [3.2, -1.2, 2.8, 1.2], [0.4, -3.4, 3.4, 1.1], [5.2, 2.4, 2.0, 0.9]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(1, 36), patchMat);
    p.rotation.x = -PI / 2;
    p.position.set(px, 0.006, pz);
    p.scale.set(sx, sz, 1);
    p.receiveShadow = true;
    g.add(p);
  }
  const hillMatA = clay(0x86d9a8, { roughness: 0.8, clearcoat: 0 });
  const hillMatB = clay(0x9be4b8, { roughness: 0.8, clearcoat: 0 });
  add(g, sphere(1, hillMatA, { seg: 32, cast: false, scale: [10, 2.6, 5] }), [-8.5, -0.4, -12.5]);
  add(g, sphere(1, hillMatB, { seg: 32, cast: false, scale: [11, 3.0, 5] }), [7.5, -0.5, -14.5]);
  add(g, sphere(1, hillMatA, { seg: 32, cast: false, scale: [9, 1.8, 4.5] }), [-0.5, -0.3, -17]);

  // Stepping-stone path curving toward the camera
  const stoneMat = clay(0xffe9d2, { roughness: 0.7 });
  const stoneMat2 = clay(0xffd9c9, { roughness: 0.7 });
  const stones = [[-2.35, 2.6, 0.5], [-1.95, 1.7, 0.42], [-1.35, 0.95, 0.36], [-0.55, -0.1, 0.34], [0.25, -1.0, 0.34], [0.95, -1.95, 0.33], [1.6, -2.9, 0.34]];
  stones.forEach(([sx, sz, s], i) => {
    add(g, cylinder(s * 1.05, s * 1.12, 0.055, i % 2 ? stoneMat : stoneMat2, { seg: 24, cast: false }), [sx, 0.018, sz], [0, i * 0.7, 0], [1, 1, 0.78]);
  });

  // Picket fence + bushes at the back (filled borders)
  addFence(g, -6.6, -2.4, -4.6, 0, 0.85, 0.55);
  addFence(g, 2.4, 6.6, -4.6, 0, 0.85, 0.55);
  addFence(g, -7.2, -6.8, -4.4, 0, 0.85, 0.55);
  addFence(g, 6.8, 7.2, -4.4, 0, 0.85, 0.55);
  addBush(g, -2.9, -4.1, 1.25);
  addBush(g, 2.95, -4.15, 1.3);
  addBush(g, 0.1, -4.8, 1.05, 0x63cf9d, 0x7fdcae);

  // Trees framing the scene (filled borders to avoid empty edges)
  addTree(g, -5.2, -3.1, 1.5, festive ? 1 : 0);
  addTree(g, -7.1, -4.2, 1.6, festive ? 1 : 0);
  addTree(g, 4.25, -3.55, 1.42, 0);
  addTree(g, 6.8, -4.2, 1.6, festive ? 1 : 0);
  addTree(g, 1.85, -5.6, 0.9, 1);
  addTree(g, -1.6, -6.0, 0.8, 0);

  // Sun + drifting clouds
  const sunPos = festive ? [4.7, 4.55, -9.5] : [-4.6, 4.55, -9.5];
  dynamic.sun = addSun(g, ...sunPos, festive ? 1.05 : 0.95, true);
  dynamic.clouds = [
    addCloud(g, -1.2, 4.9, -11, 1.15, 0xffffff, 0.96),
    addCloud(g, 4.2, 4.0, -12.5, 1.0, 0xfff1f6, 0.92),
    addCloud(g, -6.6, 3.4, -12.5, 0.85, 0xfff6fb, 0.9),
    addCloud(g, 0.8, 5.6, -14, 0.8, 0xfff8ef, 0.85),
  ];
  dynamic.cloudBase = dynamic.clouds.map((c) => c.position.x);

  // Flowers (edges & foreground), deterministic
  const flowerCols = [PALETTE.coral, PALETTE.sun, 0xffffff, PALETTE.lavender, 0xff9fbd, 0x7fc8ff, 0xffa45c];
  const spots = [
    [-5.2, 1.8], [-4.9, 2.6], [-5.6, 0.8], [-6.4, -0.2],
    [-3.5, 1.5], [-2.9, 2.3], [-4.2, 0.5], [-3.9, -1.4], [-3.1, -0.4], [-2.7, -2.2], [-4.9, 1.9],
    [3.4, 1.6], [3.0, 2.4], [4.1, 0.6], [3.8, -1.2], [3.05, -0.45], [2.9, -2.2], [4.9, 1.7],
    [5.8, 2.0], [6.2, 1.0], [6.9, -0.4],
    [-0.4, 2.9], [0.9, 3.2], [-1.6, 3.4], [2.2, 2.9], [-3.9, 3.1], [4.3, 3.0],
    [-1.2, -3.5], [1.4, -3.6], [-2.2, -3.3], [2.1, -3.4],
  ];
  dynamic.flowers = [];
  spots.forEach(([fx, fz], i) => {
    const scale = 0.82 + rnd() * 0.5;
    const f = addFlower(g, fx, fz, flowerCols[i % flowerCols.length], scale, 0.4 + rnd() * 0.18);
    f.rotation.y = (rnd() - 0.5) * 0.5;
    dynamic.flowers.push({ obj: f, phase: rnd() * TAU });
  });
  if (festive) {
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const fx = side * (2.4 + rnd() * 2.6);
      const fz = 0.2 + rnd() * 3.3;
      const f = addFlower(g, fx, fz, flowerCols[(i + 3) % flowerCols.length], 0.9 + rnd() * 0.55, 0.48 + rnd() * 0.2);
      dynamic.flowers.push({ obj: f, phase: rnd() * TAU });
    }
  }

  // Little grass tufts along the bottom edge for foreground depth
  const tuftMat = clay(0x6fce97, { roughness: 0.65 });
  for (const [tx, tz, s] of [[-2.45, 2.75, 1], [-2.9, 2.2, 0.7], [2.55, 2.7, 1.05], [3.0, 2.15, 0.75], [0.2, 3.1, 0.7]]) {
    const tuft = group('tuft', [tx, 0, tz]);
    tuft.scale.setScalar(s);
    for (const [dx, h, rz] of [[0, 0.34, 0], [-0.09, 0.26, 0.32], [0.09, 0.27, -0.32]]) {
      add(tuft, cone(0.065, h, tuftMat, { seg: 10 }), [dx, h / 2, 0], [0, 0, rz], [1, 1, 0.8]);
    }
    g.add(tuft);
  }

  // Wooden garden sign
  const sign = group('sign', [2.95, 0, -2.5]);
  sign.rotation.y = -0.35;
  const wood = clay(PALETTE.wood, { roughness: 0.65 });
  const woodDeep = clay(PALETTE.woodDeep, { roughness: 0.68 });
  add(sign, cylinder(0.07, 0.08, 1.25, woodDeep, { seg: 14 }), [0, 0.62, 0]);
  const boardTex = canvasTexture(512, 192, (ctx, w, h) => {
    ctx.fillStyle = '#ffe3bd';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d38f65';
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#8c4a2f';
    ctx.font = '700 78px Fredoka, "Baloo 2", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Jardín de Lumi', w / 2, h / 2 + 6);
  });
  const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.65 });
  add(sign, rbox(1.22, 0.5, 0.09, 0.06, wood), [0, 1.22, 0]);
  add(sign, plane(1.08, 0.4, boardMat), [0, 1.22, 0.052]);
  add(sign, sphere(0.06, glossy(PALETTE.sun, { roughness: 0.3 }), { seg: 14 }), [-0.52, 1.42, 0.06]);
  add(sign, sphere(0.06, glossy(PALETTE.sun, { roughness: 0.3 }), { seg: 14 }), [0.52, 1.42, 0.06]);
  g.add(sign);

  // Butterflies (2 in garden, 4 in finale)
  dynamic.butterflies = [];
  const bfSpecs = festive
    ? [[PALETTE.coral, 3.1, 2.2, 0.5], [PALETTE.sun, -2.9, 2.5, 1.1], [PALETTE.lavender, 1.4, 2.9, 2.2], [0x7fc8ff, -1.2, 2.3, 3.3]]
    : [[PALETTE.coral, 3.2, 2.3, 0.6], [PALETTE.sun, -2.6, 2.7, 1.9]];
  for (const [col, bx, by, ph] of bfSpecs) {
    const b = addButterfly(g, col, ph);
    b.position.set(bx, by, 0.9);
    b.scale.setScalar(festive ? 1.25 : 1.15);
    dynamic.butterflies.push(b);
  }

  if (festive) {
    // Rainbow behind the scene, balloons, bunting and extra sparkle
    addRainbow(g, 0, 1.2, -10.5, 8.4, 0.26, 0.88);
    addBunting(g, -4.1, 4.35, -2.5, 4.2, 4.55, -2.9, 1.25, 17, [PALETTE.coral, PALETTE.sun, PALETTE.teal, PALETTE.lavender, 0xff9fbd, 0x7fc8ff], 1.05);

    // Balloon clusters
    const balloonCols = [PALETTE.coral, PALETTE.sun, PALETTE.teal, PALETTE.lavender, 0xff9fbd, 0x7fc8ff];
    const clusters = [[-3.75, 1.25, -2.2, 0.85], [3.85, 1.15, -2.4, 0.9]];
    dynamic.balloons = [];
    clusters.forEach(([cx, cy, cz, s], ci) => {
      const cl = group('balloons', [cx, cy, cz]);
      cl.scale.setScalar(s);
      const stringMat = new THREE.MeshStandardMaterial({ color: 0xfff4e2, roughness: 0.8 });
      for (let i = 0; i < 3; i++) {
        const ang = (i - 1) * 0.42 + ci * 0.2;
        const phi = 1.45 + (i - 1) * 0.28;
        const bx = Math.sin(ang) * 1.35;
        const by = Math.cos(ang) * 1.7 + (i === 1 ? 0.25 : 0);
        const bMat = glossy(balloonCols[(i + ci * 2) % balloonCols.length], { roughness: 0.18 });
        add(cl, sphere(0.43, bMat, { seg: 28, scale: [0.92, 1.12, 0.92] }), [bx, by, 0]);
        add(cl, cone(0.075, 0.14, bMat, { seg: 12 }), [bx, by - 0.53, 0]);
        add(cl, sphere(0.12, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, toneMapped: false }), { seg: 12, scale: [0.7, 1.1, 0.3], cast: false }), [bx - 0.17, by + 0.2, 0.36], [0, 0, 0.4]);
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(bx, by - 0.6, 0),
          new THREE.Vector3(bx * 0.55 + Math.sin(phi) * 0.1, by * 0.42, 0.04),
          new THREE.Vector3(Math.sin(phi) * 0.12, -cy + 0.02, 0.05 + Math.cos(phi) * 0.08),
        ]);
        const str = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.016, 5, false), stringMat);
        cl.add(str);
      }
      g.add(cl);
      dynamic.balloons.push({ obj: cl, baseY: cy, phase: ci * 1.7 });
    });

    // Two big star decorations on the fence line
    for (const [sx, sy, sz, s] of [[-2.25, 2.1, -3.0, 0.3], [2.35, 2.25, -3.1, 0.26], [0.1, 4.7, -5.5, 0.32]]) {
      const st = starMesh(s, s * 0.34, glossy(PALETTE.sun, { roughness: 0.3 }), { pos: [sx, sy, sz] });
      st.castShadow = false;
      g.add(st);
      dynamic.stars = dynamic.stars ?? [];
      dynamic.stars.push({ obj: st, phase: sx * 1.3 + sy });
    }
  }

  function update(t) {
    // sun rays spin
    if (dynamic.sun) {
      dynamic.sun.rays.rotation.z = t * 0.22;
      dynamic.sun.group.position.y += 0; // static
    }
    dynamic.clouds.forEach((c, i) => {
      c.position.x = dynamic.cloudBase[i] + Math.sin(t * 0.07 + i * 1.6) * 0.55;
      c.position.y += 0;
    });
    dynamic.flowers.forEach((f) => {
      f.obj.rotation.z = Math.sin(t * 1.5 + f.phase) * 0.045;
    });
    animateButterflies(dynamic.butterflies, t);
    if (dynamic.balloons) {
      dynamic.balloons.forEach((b, i) => {
        b.obj.position.y = b.baseY + Math.sin(t * 0.9 + b.phase) * 0.09;
        b.obj.rotation.z = Math.sin(t * 0.6 + b.phase) * 0.035;
      });
    }
    if (dynamic.stars) {
      dynamic.stars.forEach((s) => {
        s.obj.rotation.y = t * 0.9 + s.phase;
        const p = 1 + Math.sin(t * 2.4 + s.phase) * 0.08;
        s.obj.scale.setScalar(p);
      });
    }
  }

  return { group: g, update };
}

/* -------------------------------------------------------------------------- */
/*  PLAYHOUSE (Verse 2 & Chorus 2)                                             */
/* -------------------------------------------------------------------------- */
function buildPlayhouse() {
  const g = group('Playhouse');
  const dynamic = {};

  const wallColor = '#ffe9df';
  const wallStripe = '#ffd7d0';
  const wallTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = wallColor;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = wallStripe;
    for (let x = 0; x < w; x += 96) ctx.fillRect(x, 0, 44, h);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (let y = 30; y < h; y += 96) {
      for (let x = 70; x < w; x += 96) {
        ctx.beginPath();
        ctx.arc(x + ((y / 96) % 2) * 48, y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(3, 2);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 });

  const back = plane(19, 9.5, wallMat, { pos: [0, 4.4, -6.6] });
  back.receiveShadow = true;
  g.add(back);

  // Side walls with the same wallpaper
  for (const side of [-1, 1]) {
    const sideTex = wallTex.clone();
    sideTex.needsUpdate = true;
    sideTex.repeat.set(2, 2);
    const sw = plane(9.5, 9.5, new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.85 }), { pos: [side * 7.4, 4.4, -2.2], rot: [0, -side * PI / 2, 0] });
    sw.receiveShadow = true;
    g.add(sw);
  }

  // Wainscoting and trim
  const wainMat = clay(0xbdeee6, { roughness: 0.6 });
  add(g, rbox(19, 1.15, 0.22, 0.06, wainMat), [0, 0.575, -6.42]);
  add(g, rbox(19, 0.14, 0.3, 0.06, clay(0xfffaf0, { roughness: 0.5 })), [0, 1.18, -6.36]);
  add(g, rbox(19, 0.2, 0.3, 0.08, clay(0xffc9d6, { roughness: 0.55 })), [0, 6.9, -6.42]);
  // baseboards
  add(g, rbox(19, 0.2, 0.2, 0.05, clay(0xfffaf0, { roughness: 0.55 })), [0, 0.1, -6.45]);

  // Wooden floor
  const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f3c191';
    ctx.fillRect(0, 0, w, h);
    const cols = ['#efb886', '#f6c79a', '#eab27f', '#f4c294'];
    const plank = 64;
    for (let i = 0; i < h / plank; i++) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(0, i * plank, w, plank - 3);
      ctx.fillStyle = 'rgba(160,95,55,0.35)';
      ctx.fillRect(0, i * plank + plank - 3, w, 3);
      const off = (i % 2) * 120 + 40;
      ctx.fillRect(off, i * plank, 3, plank);
      ctx.fillRect(off + 260, i * plank, 3, plank);
    }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(4, 4);
  floorTex.anisotropy = 8;
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62 });
  const floor = plane(19, 20, floorMat, { rot: [-PI / 2, 0, 0], pos: [0, 0, 1.8] });
  floor.receiveShadow = true;
  g.add(floor);

  // Round rug with concentric pastel rings
  const rug = group('rug', [0, 0, 0.25]);
  const ringCols = [PALETTE.coral, 0xfff4e2, PALETTE.teal, 0xffe066, PALETTE.lavender, 0xfff4e2];
  ringCols.forEach((c, i) => {
    const r = 2.95 - i * 0.36;
    const mat = clay(c, { roughness: 0.82, clearcoat: 0.02, sheen: 0.55 });
    add(rug, cylinder(r, r, 0.028, mat, { seg: 56, cast: false }), [0, 0.014 + i * 0.004, 0]);
  });
  // scalloped rug edge (little bumps)
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    add(rug, sphere(0.17, clay(PALETTE.coral, { roughness: 0.85, clearcoat: 0.02 }), { seg: 14, cast: false, scale: [1, 0.16, 1] }), [Math.cos(a) * 3.02, 0.03, Math.sin(a) * 3.02]);
  }
  g.add(rug);

  // Window with sky view, curtains and a flower pot
  const win = group('window', [-2.95, 3.5, -6.48]);
  add(win, rbox(2.55, 2.85, 0.16, 0.16, clay(0xfffaf0, { roughness: 0.5 }), { pos: [0, 0, 0.04] }));
  const skyTex = canvasTexture(256, 256, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#8fd3ff');
    gr.addColorStop(0.62, '#d9f2ff');
    gr.addColorStop(1, '#fff2cf');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
    // sun
    ctx.fillStyle = '#ffe07a';
    ctx.beginPath();
    ctx.arc(190, 62, 30, 0, Math.PI * 2);
    ctx.fill();
    // cloud
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    for (const [x, y, r] of [[70, 78, 22], [98, 68, 28], [126, 80, 20], [96, 86, 26]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // hills
    ctx.fillStyle = '#9fe3b9';
    ctx.beginPath();
    ctx.ellipse(50, 250, 150, 95, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#86d9a8';
    ctx.beginPath();
    ctx.ellipse(220, 268, 150, 100, 0, 0, Math.PI * 2);
    ctx.fill();
    // tree
    ctx.fillStyle = '#c98a5c';
    ctx.fillRect(150, 176, 10, 46);
    ctx.fillStyle = '#4fbc8a';
    ctx.beginPath();
    ctx.arc(155, 168, 30, 0, Math.PI * 2);
    ctx.fill();
  });
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, toneMapped: false });
  add(win, plane(2.15, 2.45, skyMat), [0, 0, 0.128]);
  // mullions
  add(win, rbox(0.09, 2.45, 0.07, 0.03, clay(0xfffaf0, { roughness: 0.5 })), [0, 0, 0.16]);
  add(win, rbox(2.15, 0.09, 0.07, 0.03, clay(0xfffaf0, { roughness: 0.5 })), [0, 0.08, 0.16]);
  // sill
  add(win, rbox(2.85, 0.14, 0.42, 0.05, clay(0xfffaf0, { roughness: 0.5 })), [0, -1.52, 0.2]);
  // flower pot on the sill
  add(win, cylinder(0.19, 0.14, 0.26, glossy(PALETTE.coral, { roughness: 0.35 }), { seg: 18 }), [0.85, -1.3, 0.24]);
  const potFlower = group('potFlower', [0.85, -1.17, 0.24]);
  add(potFlower, sphere(0.2, clay(PALETTE.leaf, { roughness: 0.6, scale: [1, 0.7, 1] })), [0, 0.04, 0]);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    add(potFlower, sphere(0.07, clay(i % 2 ? PALETTE.coral : PALETTE.sun, { roughness: 0.5 }), { seg: 14 }), [Math.cos(a) * 0.12, 0.22 + Math.sin(a) * 0.07, 0.06]);
  }
  add(potFlower, sphere(0.055, glossy(PALETTE.sun), { seg: 12 }), [0, 0.22, 0.11]);
  win.add(potFlower);
  // curtains
  const curtainMat = clay(0xff9db5, { roughness: 0.75, sheen: 0.6 });
  for (const side of [-1, 1]) {
    const cur = group('curtain', [side * 1.45, 0.05, 0.24]);
    add(cur, capsule(0.2, 2.1, curtainMat, { radialSeg: 16, scale: [1, 1, 0.55] }), [0, 0, 0]);
    add(cur, capsule(0.16, 2.0, curtainMat, { radialSeg: 16, scale: [1, 1, 0.55] }), [side * 0.2, -0.02, 0.02]);
    add(cur, torus(0.2, 0.06, clay(PALETTE.sun, { roughness: 0.55 }), { radialSeg: 10 }), [side * 0.04, -0.35, 0.02], [PI / 2, 0, 0]);
    win.add(cur);
  }
  const valance = add(win, rbox(3.4, 0.34, 0.3, 0.14, clay(0xff8fab, { roughness: 0.72, sheen: 0.6 })), [0, 1.62, 0.26]);
  add(win, cylinder(0.045, 0.045, 3.95, glossy(PALETTE.woodDeep, { roughness: 0.4 }), { seg: 12 }), [0, 1.82, 0.24], [0, 0, PI / 2]);
  for (const side of [-1, 1]) add(win, sphere(0.1, glossy(PALETTE.sun, { roughness: 0.3 }), { seg: 16 }), [side * 2.0, 1.82, 0.24]);
  g.add(win);

  // Framed drawings on the wall
  const frameCol = clay(0xfffaf0, { roughness: 0.55 });
  const makeDrawing = (x, y, w, h, draw) => {
    const tex = canvasTexture(256, 256, draw);
    const f = group('frame', [x, y, -6.55]);
    add(f, rbox(w + 0.26, h + 0.26, 0.12, 0.07, frameCol), [0, 0, 0]);
    add(f, plane(w, h, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })), [0, 0, 0.068]);
    g.add(f);
    return f;
  };
  makeDrawing(-0.35, 4.2, 0.85, 0.85, (ctx, w, h) => {
    ctx.fillStyle = '#fff7ea';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ff8fa9';
    ctx.beginPath();
    ctx.moveTo(128, 200);
    ctx.bezierCurveTo(10, 120, 50, 34, 128, 94);
    ctx.bezierCurveTo(206, 34, 246, 120, 128, 200);
    ctx.fill();
  });
  makeDrawing(1.05, 3.45, 0.82, 0.82, (ctx, w, h) => {
    ctx.fillStyle = '#e8f7ff';
    ctx.fillRect(0, 0, w, h);
    const cols = ['#ff7d92', '#ffa45c', '#ffd75e', '#7fe0a2', '#6fc3ff', '#a68bf5'];
    cols.forEach((c, i) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(128, 190, 96 - i * 13, Math.PI, 0);
      ctx.stroke();
    });
  });
  makeDrawing(3.45, 4.3, 0.9, 0.9, (ctx, w, h) => {
    ctx.fillStyle = '#fffbe8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffcc4d';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 92 : 42;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = 128 + Math.cos(a) * r;
      const py = 132 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  });

  // Toy shelf on the right
  const shelf = group('shelf', [3.55, 0, -6.15]);
  const shelfMat = clay(PALETTE.wood, { roughness: 0.62 });
  const shelfDeep = clay(PALETTE.woodDeep, { roughness: 0.65 });
  add(shelf, rbox(3.1, 4.0, 0.62, 0.12, shelfDeep), [0, 2.0, 0]);
  add(shelf, rbox(2.86, 3.72, 0.2, 0.06, clay(0xffe0c2, { roughness: 0.7 })), [0, 2.0, 0.24]);
  for (const sy of [0.95, 1.85, 2.75, 3.6]) {
    add(shelf, rbox(2.9, 0.11, 0.36, 0.05, shelfMat), [0, sy, 0.36]);
  }
  const blockCols = [PALETTE.coral, PALETTE.sun, PALETTE.teal, PALETTE.lavender, 0x7fc8ff, 0xff9fbd];
  const items = [
    // [x, y, w, h, depth, colorIndex, rotZ]
    [-0.95, 1.25, 0.42, 0.42, 0.34, 0, 0.06],
    [-0.5, 1.22, 0.36, 0.36, 0.32, 1, -0.05],
    [-0.05, 1.28, 0.46, 0.46, 0.34, 2, 0.03],
    [0.55, 1.2, 0.34, 0.34, 0.3, 3, 0.1],
    [0.95, 1.24, 0.4, 0.4, 0.32, 4, -0.08],
    [-0.9, 2.14, 0.38, 0.38, 0.32, 5, -0.04],
    [-0.38, 2.17, 0.44, 0.44, 0.34, 2, 0.05],
    [0.2, 2.1, 0.34, 0.34, 0.3, 1, 0.0],
    [0.95, 2.2, 0.5, 0.5, 0.36, 0, 0.08],
  ];
  for (const [ix, iy, w, h, d, ci, rz] of items) {
    add(shelf, rbox(w, h, d, 0.07, clay(blockCols[ci], { roughness: 0.5 })), [ix, iy, 0.38], [0, 0, rz]);
  }
  // a round ball and a little toy rocket/robot silhouette on the top shelf
  add(shelf, sphere(0.3, glossy(PALETTE.coral, { roughness: 0.2 }), { seg: 24 }), [-0.85, 3.3, 0.4]);
  add(shelf, torus(0.3, 0.035, glossy(0xfff4e2, { roughness: 0.25 }), { radialSeg: 8 }), [-0.85, 3.3, 0.4], [0.4, 0.3, 0]);
  add(shelf, rbox(0.5, 0.55, 0.36, 0.1, clay(PALETTE.teal, { roughness: 0.45 })), [0.35, 3.32, 0.4]);
  add(shelf, sphere(0.2, glossy(PALETTE.sun, { roughness: 0.3 }), { seg: 20 }), [0.35, 3.74, 0.4]);
  add(shelf, cylinder(0.05, 0.05, 0.22, glossy(PALETTE.cream, { roughness: 0.3 }), { seg: 12 }), [0.35, 4.02, 0.4]);
  // A plush bunny on top
  add(shelf, sphere(0.28, clay(0xfff1e6, { roughness: 0.8, sheen: 0.6 }), { scale: [1, 1.1, 0.9] }), [-1.05, 4.2, 0.36]);
  for (const s of [-1, 1]) add(shelf, capsule(0.07, 0.34, clay(0xfff1e6, { roughness: 0.8 }), { radialSeg: 12 }), [-1.05 + s * 0.14, 4.62, 0.36], [0, 0, s * -0.18]);
  add(shelf, sphere(0.035, glossy(0x4a2a33), { seg: 10 }), [-1.15, 4.25, 0.6]);
  add(shelf, sphere(0.035, glossy(0x4a2a33), { seg: 10 }), [-0.95, 4.25, 0.6]);
  add(shelf, sphere(0.04, glossy(PALETTE.coral), { seg: 10 }), [-1.05, 4.16, 0.61]);
  g.add(shelf);

  // Bunting across the ceiling, two strings
  const buntCols = [PALETTE.coral, PALETTE.sun, PALETTE.teal, 0xfff4e2, PALETTE.lavender, 0xff9fbd];
  dynamic.bunting = addBunting(g, -5.3, 6.25, -5.6, 5.3, 6.35, -5.6, 1.05, 19, buntCols, 1.35);

  // Bean bag & toy chest on the left/right foreground corners
  const bean = group('beanbag', [-4.15, 0, -1.85]);
  add(bean, sphere(0.92, clay(0xc3a8f8, { roughness: 0.8, sheen: 0.65 }), { seg: 32, scale: [1.1, 0.72, 1.0] }), [0, 0.5, 0]);
  add(bean, sphere(0.55, clay(0xd9c6ff, { roughness: 0.82, sheen: 0.65 }), { seg: 24, scale: [1.1, 0.55, 1.0] }), [-0.1, 0.92, -0.25]);
  g.add(bean);

  // Big plush star pillow near the bean bag
  const pillow = starMesh(0.55, 0.22, clay(PALETTE.sun, { roughness: 0.8, sheen: 0.5 }), { pos: [-2.75, 0.32, -1.3], rot: [-1.15, 0.25, 0.2] });
  g.add(pillow);

  // Stacked toy blocks on the right foreground
  const stack = group('blockStack', [3.35, 0, -1.6]);
  add(stack, rbox(0.62, 0.62, 0.62, 0.11, clay(PALETTE.coral, { roughness: 0.5 })), [0, 0.31, 0], [0, 0.25, 0]);
  add(stack, rbox(0.54, 0.54, 0.54, 0.1, clay(PALETTE.teal, { roughness: 0.5 })), [0.06, 0.88, -0.02], [0, 0.62, 0]);
  add(stack, rbox(0.46, 0.46, 0.46, 0.09, clay(PALETTE.sun, { roughness: 0.5 })), [-0.02, 1.37, 0.03], [0, 0.12, 0.05]);
  g.add(stack);
  // single blocks on the floor to the left
  add(g, rbox(0.5, 0.5, 0.5, 0.09, clay(PALETTE.lavender, { roughness: 0.5 })), [-2.0, 0.25, 1.75], [0, 0.5, 0]);
  add(g, sphere(0.26, glossy(0x7fc8ff, { roughness: 0.2 }), { seg: 24 }), [-2.65, 0.26, 1.35]);

  // Warm hanging lamps (visual only, glow spheres)
  for (const [lx, ly, lz] of [[-1.6, 6.1, -3.4], [2.1, 6.0, -3.6]]) {
    const lamp = group('lamp', [lx, ly, lz]);
    add(lamp, cylinder(0.02, 0.02, 1.4, clay(0x8c6a5a, { roughness: 0.6 }), { seg: 8, cast: false }), [0, 0.7, 0]);
    add(lamp, cone(0.42, 0.36, clay(PALETTE.sun, { roughness: 0.5, emissive: 0xffb830, emissiveIntensity: 0.3 }), { seg: 24, open: true }), [0, -0.12, 0]);
    add(lamp, sphere(0.17, glow(0xfff0c0, 1.8), { seg: 18, cast: false }), [0, -0.28, 0]);
    halo(lamp, 0, -0.3, 0.1, 1.8, 'rgba(255,232,170,0.9)', 0.5);
    g.add(lamp);
  }

  // A little bubble machine bucket in the corner (ties into the theme)
  const bucket = group('bubbleBucket', [2.1, 0, -4.6]);
  add(bucket, cylinder(0.36, 0.28, 0.52, glossy(PALETTE.teal, { roughness: 0.35 }), { seg: 24 }), [0, 0.26, 0]);
  add(bucket, torus(0.36, 0.05, glossy(0xfff4e2, { roughness: 0.3 }), { radialSeg: 10 }), [0, 0.52, 0], [PI / 2, 0, 0]);
  add(bucket, cylinder(0.31, 0.31, 0.04, new THREE.MeshStandardMaterial({ color: 0xcff3ff, roughness: 0.15, transparent: true, opacity: 0.8 }), { seg: 24, cast: false }), [0, 0.48, 0]);
  add(bucket, capsule(0.028, 0.5, clay(PALETTE.coral, { roughness: 0.45 }), { radialSeg: 10 }), [0.2, 0.62, 0.12], [0.2, 0, -0.55]);
  add(bucket, torus(0.1, 0.028, glossy(PALETTE.coral, { roughness: 0.35 }), { radialSeg: 10 }), [0.38, 0.95, 0.2], [0.2, 0, -0.55]);
  g.add(bucket);
  dynamic.bucketBubbles = [];
  for (let i = 0; i < 6; i++) {
    const b = sphere(0.09 + (i % 3) * 0.035, bubbleFilm([0xc5efff, 0xffd6ea, 0xfff3bf, 0xd6f8e8][i % 4], 0.36), { seg: 16, cast: false });
    b.position.set(2.5, 1.0, -4.4);
    g.add(b);
    dynamic.bucketBubbles.push({ mesh: b, phase: i / 6, speed: 0.16 + (i % 3) * 0.03, drift: 0.4 + (i % 4) * 0.1 });
  }

  dynamic.counter = 0;
  function update(t) {
    // gentle bunting sway
    dynamic.bunting.children.forEach((m) => {
      if (m.userData.phase !== undefined) m.rotation.z = m.userData.baseRotZ + Math.sin(t * 1.4 + m.userData.phase) * 0.07;
    });
    // bucket bubbles rising
    for (const b of dynamic.bucketBubbles) {
      const cyc = (((t * b.speed + b.phase) % 1) + 1) % 1;
      const env = Math.min(1, cyc / 0.1) * (1 - Math.max(0, (cyc - 0.78) / 0.22));
      b.mesh.position.set(2.5 + cyc * b.drift + Math.sin(t * 1.2 + b.phase * 9) * 0.12, 1.05 + cyc * 2.3, -4.35 + Math.sin(t * 0.9 + b.phase * 5) * 0.2);
      b.mesh.scale.setScalar(env * (0.8 + 0.7 * cyc));
    }
  }

  return { group: g, update };
}

/* -------------------------------------------------------------------------- */
/*  SKY (Bridge — count, clap, freeze)                                         */
/* -------------------------------------------------------------------------- */
function buildSky() {
  const g = group('CloudSky');
  const rnd = mulberry32(777);
  const dynamic = { clouds: [], stars: [], bigBubbles: [] };

  // Soft fluffy cloud stage at y ~ 0
  const stageSpecs = [
    [0, -0.88, 0.35, 1.6, 0xffffff],
    [-2.0, -0.98, 0.25, 1.35, 0xfff6fb],
    [2.05, -1.0, 0.2, 1.4, 0xfff6fb],
    [-0.7, -1.12, -1.3, 1.75, 0xf4f8ff],
    [1.55, -1.15, -1.5, 1.8, 0xf4f8ff],
    [-3.6, -1.05, -1.1, 1.3, 0xfff4fa],
    [3.75, -1.08, -1.3, 1.35, 0xfff4fa],
    [0.4, -1.25, -3.0, 2.3, 0xf0f4ff],
    [-3.3, -1.4, -3.6, 2.0, 0xf3f0ff],
    [3.3, -1.5, -3.8, 2.1, 0xf3f0ff],
    [0.0, -1.7, -5.6, 2.7, 0xf1f5ff],
  ];
  for (const [cx, cy, cz, cs, col] of stageSpecs) {
    addCloud(g, cx, cy, cz, cs, col, 1);
  }

  // Rainbow arch
  addRainbow(g, 0, 0.9, -11.2, 9.2, 0.3, 0.94);
  // gate clouds at the base of the rainbow
  addCloud(g, -8.7, -0.2, -10.6, 1.9, 0xfff3fa, 1);
  addCloud(g, 8.7, -0.2, -10.6, 1.9, 0xfff3fa, 1);

  // Low sun with soft halo
  dynamic.sun = addSun(g, 4.9, 4.35, -10.2, 0.9, false);
  // a moon-ish pastel cloud friend on the left
  addCloud(g, -5.3, 4.2, -10.2, 1.3, 0xffe9f2, 0.95);

  // Floating clouds at many depths
  const cloudSpecs = [
    [-6.4, 2.6, -7.5, 1.45, 0xffffff], [-3.2, 4.6, -8.5, 1.1, 0xfff0f7], [3.4, 5.2, -9.0, 1.25, 0xffffff],
    [6.6, 3.0, -7.0, 1.5, 0xfff3fa], [-1.0, 3.1, -6.6, 0.95, 0xfff8fc], [1.9, 2.2, -5.6, 0.8, 0xffffff],
    [-5.2, 0.6, -4.6, 1.15, 0xfff4fb], [5.6, 0.8, -5.0, 1.2, 0xfff4fb], [0.4, 5.5, -6.4, 0.85, 0xfff7ef],
    [-7.6, 4.8, -12.5, 1.7, 0xffeef7], [7.8, 5.4, -13, 1.8, 0xffeef7],
  ];
  cloudSpecs.forEach(([x, y, z, s, col], i) => {
    const c = addCloud(g, x, y, z, s, col, 1);
    dynamic.clouds.push({ obj: c, baseX: x, baseY: y, phase: i * 1.37, speed: 0.05 + (i % 4) * 0.018, amp: 0.35 + (i % 3) * 0.25 });
  });

  // Twinkling mini stars in the upper sky
  const starSpots = [];
  for (let i = 0; i < 26; i++) {
    const x = -9 + rnd() * 18;
    const y = 3.4 + rnd() * 4.6;
    if (Math.hypot(x, y - 0.9) < 9.0 && y < 9.6 && x > -6.5 && x < 6.5) continue;
    starSpots.push([x, y, -11 - rnd() * 3, 0.16 + rnd() * 0.2]);
  }
  for (const [sx, sy, sz, ss] of starSpots) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff6cf, toneMapped: false });
    const p = new THREE.Shape();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? ss : ss * 0.32;
      const a = (i * PI) / 4 - PI / 2;
      if (i === 0) p.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else p.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    p.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(p), mat);
    m.position.set(sx, sy, sz);
    g.add(m);
    dynamic.stars.push({ obj: m, phase: rnd() * TAU, speed: 1.2 + rnd() * 2.2 });
  }

  // Decorative floating bubbles (bigger, transparent)
  for (let i = 0; i < 12; i++) {
    const col = [0xffffff, 0xc5efff, 0xffd6ea, 0xfff3bf, 0xd6f8e8, 0xe2d4ff][i % 6];
    const r = 0.28 + rnd() * 0.42;
    const mesh = sphere(r, bubbleFilm(col, 0.28), { seg: 24, cast: false, receive: false });
    const x = -7.5 + rnd() * 15;
    const baseY = 0.8 + rnd() * 4.4;
    const z = -6.5 + rnd() * 5.5;
    mesh.position.set(x, baseY, z);
    g.add(mesh);
    // highlight
    const hl = sphere(r * 0.22, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, toneMapped: false, depthWrite: false }), { seg: 10, cast: false, receive: false, scale: [1, 1.3, 0.5] });
    hl.position.set(-r * 0.34, r * 0.38, r * 0.75);
    mesh.add(hl);
    dynamic.bigBubbles.push({ mesh, baseX: x, baseY, phase: rnd() * TAU, amp: 0.2 + rnd() * 0.25, speed: 0.4 + rnd() * 0.5 });
  }

  function update(t) {
    for (const c of dynamic.clouds) {
      c.obj.position.x = c.baseX + Math.sin(t * c.speed + c.phase) * c.amp;
      c.obj.position.y = c.baseY + Math.cos(t * c.speed * 0.8 + c.phase) * 0.12;
    }
    if (dynamic.sun) dynamic.sun.rays.rotation.z = -t * 0.16;
    for (const s of dynamic.stars) {
      const tw = 0.55 + 0.45 * Math.sin(t * s.speed + s.phase);
      s.obj.scale.setScalar(0.7 + 0.5 * tw);
      s.obj.rotation.z = t * 0.4 + s.phase;
    }
    for (const b of dynamic.bigBubbles) {
      b.mesh.position.y = b.baseY + Math.sin(t * b.speed + b.phase) * b.amp;
      b.mesh.position.x = b.baseX + Math.cos(t * b.speed * 0.6 + b.phase) * 0.2;
      b.mesh.rotation.y = t * 0.15 + b.phase;
    }
  }

  return { group: g, update };
}

/* -------------------------------------------------------------------------- */
/*  Environment registry & per-environment atmosphere                          */
/* -------------------------------------------------------------------------- */
/* -------------------------------------------------------------------------- */
/*  BEACH (arena, olas, sol, conchas — ambiente veraniego)                    */
/* -------------------------------------------------------------------------- */
function buildBeach() {
  const g = group('Beach');
  const dynamic = {};
  const rnd = mulberry32(202);
  const sandMat = clay(0xf4d17f, { roughness: 0.8 });
  const ground = plane(70, 52, sandMat, { rot: [-PI / 2, 0, 0], pos: [0, 0, -8] });
  ground.receiveShadow = true;
  g.add(ground);
  const waterMat = clay(0x4fc3d9, { roughness: 0.4, clearcoat: 0.5, sheen: 0.6 });
  const water = plane(70, 30, waterMat, { rot: [-PI / 2, 0, 0], pos: [0, 0, -12] });
  water.receiveShadow = true;
  g.add(water);
  dynamic.waves = [];
  for (let i = 0; i < 5; i++) {
    const wave = add(g, capsule(0.05, 2, clay(0xffffff, { roughness: 0.5, transparent: true, opacity: 0.5 }), { seg: 16, cast: false }), [0, 0.1, -10 + i * 2], [PI / 2, 0, 0], [1, 0.6, 1]);
    dynamic.waves.push({ mesh: wave, phase: i * 1.5 });
  }
  const shellCols = [0xff6b9d, 0xffc13b, 0x7fc8ff, 0xffffff];
  for (let i = 0; i < 12; i++) {
    const sx = -6 + rnd() * 12;
    const sz = -2 + rnd() * 8;
    const shell = add(g, sphere(0.15, clay(shellCols[i % shellCols.length], { roughness: 0.3 }), { seg: 16, scale: [1, 0.5, 0.8] }), [sx, 0.02, sz], [0, rnd() * TAU, 0]);
    shell.castShadow = false;
  }
  dynamic.sun = addSun(g, -4, 5, -9, 1, true);
  dynamic.clouds = [
    addCloud(g, 2, 4.5, -10, 1.1, 0xffffff, 0.95),
    addCloud(g, -4, 3.8, -12, 0.9, 0xfff8ef, 0.9),
  ];
  dynamic.cloudBase = dynamic.clouds.map((c) => c.position.x);
  function update(t) {
    if (dynamic.sun) dynamic.sun.rays.rotation.z = t * 0.2;
    dynamic.clouds.forEach((c, i) => { c.position.x = dynamic.cloudBase[i] + Math.sin(t * 0.06 + i * 1.5) * 0.6; });
    dynamic.waves.forEach((w, i) => {
      w.mesh.position.y = 0.1 + Math.sin(t * 2 + w.phase) * 0.15;
      w.mesh.scale.y = 0.6 + Math.sin(t * 2 + w.phase) * 0.2;
    });
  }
  return { group: g, update };
}

/* -------------------------------------------------------------------------- */
/*  ESPACIO (estrellas, planetas, nebulosa — ambiente cósmico)                */
/* -------------------------------------------------------------------------- */
function buildSpace() {
  const g = group('Space');
  const dynamic = { stars: [], planets: [] };
  const rnd = mulberry32(303);
  const spaceMat = clay(0x0a0a2a, { roughness: 1 });
  const ground = plane(70, 52, spaceMat, { rot: [-PI / 2, 0, 0], pos: [0, 0, -20] });
  g.add(ground);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  for (let i = 0; i < 60; i++) {
    const sx = -8 + rnd() * 16;
    const sy = 0 + rnd() * 10;
    const sz = -15 - rnd() * 10;
    const size = 0.15 + rnd() * 0.3;
    const star = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 8), starMat);
    star.position.set(sx, sy, sz);
    star.castShadow = false;
    star.receiveShadow = false;
    g.add(star);
    dynamic.stars.push({ mesh: star, phase: rnd() * TAU, speed: 1 + rnd() * 3 });
  }
  const planetSpecs = [
    { x: -5, y: 3, z: -8, r: 1.2, col: 0xff6b9d, speed: 0.8 },
    { x: 6, y: 1, z: -10, r: 0.9, col: 0x7fc8ff, speed: 1.2 },
    { x: -2, y: 5, z: -12, r: 1.5, col: 0xffd166, speed: 0.6 },
    { x: 3, y: -1, z: -9, r: 0.7, col: 0x06d6a0, speed: 1.5 },
  ];
  planetSpecs.forEach((spec) => {
    const planet = add(g, sphere(spec.r, clay(spec.col, { roughness: 0.3, clearcoat: 0.5, sheen: 0.6 }), { seg: 32 }), [spec.x, spec.y, spec.z]);
    planet.castShadow = false;
    dynamic.planets.push({ mesh: planet, ...spec, angle: rnd() * TAU });
  });
  dynamic.sun = addSun(g, -6, 6, -7, 0.8, false);
  function update(t) {
    for (const s of dynamic.stars) {
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * s.speed + s.phase));
      s.mesh.scale.setScalar(0.6 + 0.8 * tw);
    }
    for (const pl of dynamic.planets) {
      pl.angle += t * 0.01 * pl.speed;
      pl.mesh.position.y = pl.y + Math.sin(pl.angle) * 0.3;
      pl.mesh.position.x = pl.x + Math.cos(pl.angle) * 0.2;
      pl.mesh.rotation.y = t * 0.5;
    }
    if (dynamic.sun) dynamic.sun.rays.rotation.z = -t * 0.15;
  }
  return { group: g, update };
}

/* -------------------------------------------------------------------------- */
/*  CASTILLO (torres, dragones, mágico — ambiente de cuento)                  */
/* -------------------------------------------------------------------------- */
function buildCastle() {
  const g = group('Castle');
  const dynamic = {};
  const rnd = mulberry32(404);
  const grassMat = clay(0x6fce97, { roughness: 0.8 });
  const ground = plane(70, 52, grassMat, { rot: [-PI / 2, 0, 0], pos: [0, 0, -8] });
  ground.receiveShadow = true;
  g.add(ground);
  const stoneMat = clay(0xd4c7b5, { roughness: 0.7 });
  const towerSpecs = [[-4, 0, -4, 1.4], [4, 0, -4, 1.4], [-4, 0, 2, 1.2], [4, 0, 2, 1.2]];
  towerSpecs.forEach(([tx, ty, tz, h]) => {
    const tower = group('tower', [tx, ty, tz]);
    add(tower, cylinder(0.5, h, stoneMat, { seg: 24 }), [0, h / 2, 0]);
    add(tower, cylinder(0.65, 0.25, clay(0xaa9988, { roughness: 0.5 }), { seg: 24 }), [0, h + 0.12, 0]);
    add(tower, sphere(0.35, glossy(PALETTE.sun, { roughness: 0.3 }), { seg: 20 }), [0, h + 0.4, 0]);
    g.add(tower);
  });
  add(g, rbox(10, 2, 0.4, 0.1, stoneMat), [0, 1, -4]);
  add(g, rbox(1.6, 2.2, 0.45, 0.1, clay(0x8b5a3c, { roughness: 0.6 })), [-0.8, 1.1, -4.25]);
  const flagCols = [0xff6b9d, 0xffd166, 0x06d6a0, 0x118ab2];
  for (let i = 0; i < 4; i++) {
    const fx = -3.5 + i * 2.3;
    const flag = group('flag', [fx, 2, -4]);
    add(flag, cylinder(0.03, 1.2, clay(0x8b5a3c, { roughness: 0.5 }), { seg: 12 }), [0, 0.6, 0]);
    const flagMat = clay(flagCols[i % flagCols.length], { roughness: 0.5, sheen: 0.6 });
    add(flag, capsule(0.4, 0.5, flagMat, { radialSeg: 10, scale: [1, 1, 0.3] }), [0.4, 0.9, 0], [0, 0, 0.3]);
    g.add(flag);
    dynamic.flags = dynamic.flags || [];
    dynamic.flags.push({ obj: flag, phase: i });
  }
  dynamic.sun = addSun(g, 4, 5, -8, 1, true);
  dynamic.clouds = [
    addCloud(g, -3, 4, -10, 1.2, 0xfff0f5, 0.95),
    addCloud(g, 3, 3.5, -12, 1.0, 0xfff8ef, 0.9),
  ];
  dynamic.cloudBase = dynamic.clouds.map((c) => c.position.x);
  function update(t) {
    if (dynamic.sun) dynamic.sun.rays.rotation.z = t * 0.18;
    dynamic.clouds.forEach((c, i) => { c.position.x = dynamic.cloudBase[i] + Math.sin(t * 0.05 + i * 1.4) * 0.5; });
    if (dynamic.flags) {
      dynamic.flags.forEach((f, i) => { f.obj.rotation.z = Math.sin(t * 4 + f.phase) * 0.15; });
    }
  }
  return { group: g, update };
}

export const ENV_ATMOSPHERE = {
  garden: {
    background: [[0, '#7ec8f8'], [0.5, '#c9ecff'], [0.82, '#fff0d4'], [1, '#ffe4d0']],
    fog: { color: 0xd6efff, near: 18, far: 44 },
    exposure: 1.06,
    hemi: { sky: 0xe4f6ff, ground: 0xffe1c8, intensity: 1.3 },
    dir: { color: 0xfff1d8, intensity: 3.4, pos: [-4.2, 9.5, 7.5] },
    point: null,
  },
  playhouse: {
    background: [[0, '#ffe7da'], [0.6, '#ffd8cc'], [1, '#ffc8a0']],
    fog: { color: 0xffe7da, near: 18, far: 40 },
    exposure: 1.08,
    hemi: { sky: 0xfff3ea, ground: 0xffd6c2, intensity: 1.3 },
    dir: { color: 0xffe9cf, intensity: 3.0, pos: [2.8, 8.2, 8.4] },
    point: { color: 0xffd8a6, intensity: 35, distance: 18, pos: [-0.5, 5.2, 4.4] },
  },
  sky: {
    background: [[0, '#8fa7f5'], [0.38, '#c3b4f7'], [0.7, '#ffc9de'], [1, '#ffe6c4']],
    fog: { color: 0xf3d3ea, near: 20, far: 50 },
    exposure: 1.04,
    hemi: { sky: 0xeef0ff, ground: 0xffe2ef, intensity: 1.35 },
    dir: { color: 0xfff0dc, intensity: 3.2, pos: [-3.5, 9.0, 7.0] },
    point: null,
  },
  finale: {
    background: [[0, '#6fc0f5'], [0.42, '#bfe6ff'], [0.74, '#ffe9bd'], [1, '#ffd2d8']],
    fog: { color: 0xffe8cc, near: 18, far: 46 },
    exposure: 1.08,
    hemi: { sky: 0xfff3e0, ground: 0xffdccf, intensity: 1.4 },
    dir: { color: 0xffe8c2, intensity: 3.6, pos: [4.4, 9.0, 7.0] },
    point: null,
  },
  beach: {
    background: [[0, '#7ec8f8'], [0.4, '#fff0d4'], [0.8, '#ffe4d0'], [1, '#fff8e1']],
    fog: { color: 0xffe4b5, near: 20, far: 48 },
    exposure: 1.1,
    hemi: { sky: 0xe4f6ff, ground: 0xfff1d8, intensity: 1.35 },
    dir: { color: 0xfff1d8, intensity: 3.8, pos: [-3.0, 10.0, 7.0] },
    point: null,
  },
  space: {
    background: [[0, '#0a0a2a'], [0.4, '#1a1a4a'], [0.7, '#2a1a4a'], [1, '#3a1a5a']],
    fog: { color: 0x1a1a4a, near: 28, far: 58 },
    exposure: 0.98,
    hemi: { sky: 0x1a1a4a, ground: 0x0a0a2a, intensity: 0.7 },
    dir: { color: 0xffd700, intensity: 2.0, pos: [-6.0, 9.0, 6.0] },
    point: null,
  },
  castle: {
    background: [[0, '#7ec8f8'], [0.4, '#c9ecff'], [0.8, '#ffe4d0'], [1, '#ffe4d0']],
    fog: { color: 0xd6efff, near: 18, far: 46 },
    exposure: 1.07,
    hemi: { sky: 0xe4f6ff, ground: 0xfff1d8, intensity: 1.3 },
    dir: { color: 0xfff1d8, intensity: 3.5, pos: [-4.0, 9.5, 7.0] },
    point: null,
  },
};

export function buildEnvironments() {
  const garden = buildGarden({ festive: false });
  const playhouse = buildPlayhouse();
  const sky = buildSky();
  const finale = buildGarden({ festive: true });
  const beach = buildBeach();
  const space = buildSpace();
  const castle = buildCastle();
  return { garden, playhouse, sky, finale, beach, space, castle };
}
