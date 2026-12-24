import * as THREE from 'three';
import { bubbleFilm, gradientTexture } from './materials.js';

const TAU = Math.PI * 2;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smoothstep = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------
// Shared textures
// ---------------------------------------------------------------------------
let _starTex = null;
export function starSpriteTexture() {
  if (_starTex) return _starTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // 4 point sparkle
  ctx.translate(64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.98)';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? 54 : 11;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  _starTex = new THREE.CanvasTexture(c);
  _starTex.colorSpace = THREE.SRGBColorSpace;
  _starTex.minFilter = THREE.LinearFilter;
  return _starTex;
}

let _noteTextures = null;
export function noteTextures() {
  if (_noteTextures) return _noteTextures;
  const colors = ['#ff6f91', '#ffb02e', '#26b6ad', '#8b6ff0', '#3f9be6', '#ff8a5c'];
  const glyphs = ['♪', '♫'];
  _noteTextures = [];
  for (const col of colors) {
    for (const gl of glyphs) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const ctx = c.getContext('2d');
      ctx.font = '900 98px "Segoe UI Symbol", "Arial Unicode MS", "Fredoka", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeText(gl, 64, 70);
      ctx.fillStyle = col;
      ctx.fillText(gl, 64, 70);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      _noteTextures.push(tex);
    }
  }
  return _noteTextures;
}

// ---------------------------------------------------------------------------
// BubbleField — ambient soap bubbles drifting upward
// ---------------------------------------------------------------------------
export class BubbleField {
  constructor(opts = {}) {
    const {
      count = 22,
      seed = 7,
      bounds = { x: [-4.8, 4.8], y: [0.1, 5.8], z: [-4.0, -0.4] },
      size = [0.07, 0.24],
      colors = [0xffffff, 0xc5efff, 0xffd6ea, 0xd6f8e8, 0xfff3bf, 0xe2d4ff],
      opacity = 0.3,
    } = opts;
    const rnd = mulberry32(seed);
    this.group = new THREE.Group();
    this.group.name = 'Bubbles';
    this.bounds = bounds;
    this.items = [];
    this.geo = new THREE.SphereGeometry(1, 18, 12);
    this.hlGeo = new THREE.SphereGeometry(1, 8, 6);
    this.hlMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.68, depthWrite: false, toneMapped: false });
    const ySpan = bounds.y[1] - bounds.y[0];

    for (let i = 0; i < count; i++) {
      const color = colors[Math.floor(rnd() * colors.length)];
      const mat = bubbleFilm(color, opacity * (0.75 + rnd() * 0.5));
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.renderOrder = 3;
      const hl = new THREE.Mesh(this.hlGeo, this.hlMat);
      hl.position.set(-0.3, 0.38, 0.58);
      hl.scale.setScalar(0.22);
      hl.renderOrder = 4;
      mesh.add(hl);
      const r = size[0] + Math.pow(rnd(), 1.5) * (size[1] - size[0]);
      const item = {
        mesh,
        radius: r,
        baseX: bounds.x[0] + rnd() * (bounds.x[1] - bounds.x[0]),
        baseZ: bounds.z[0] + rnd() * (bounds.z[1] - bounds.z[0]),
        y0: rnd() * ySpan,
        rise: 0.16 + rnd() * 0.28,
        sway: 0.15 + rnd() * 0.45,
        swaySpeed: 0.5 + rnd() * 1.1,
        phase: rnd() * TAU,
        rotSpeed: (rnd() - 0.5) * 0.6,
      };
      this.items.push(item);
      this.group.add(mesh);
    }
    this.ySpan = ySpan;
  }

  update(t, boost = 1) {
    const { y, x } = this.bounds;
    for (const b of this.items) {
      const cyc = (((t * b.rise + b.y0) % this.ySpan) + this.ySpan) % this.ySpan / this.ySpan;
      const yy = y[0] + cyc * this.ySpan;
      const env = smoothstep(0.0, 0.09, cyc) * (1 - smoothstep(0.9, 1.0, cyc));
      const sc = b.radius * (0.72 + 0.4 * cyc) * env * (0.85 + 0.15 * boost);
      b.mesh.position.set(
        b.baseX + Math.sin(t * b.swaySpeed + b.phase) * b.sway,
        yy,
        b.baseZ + Math.cos(t * b.swaySpeed * 0.7 + b.phase) * 0.25
      );
      b.mesh.scale.setScalar(sc);
      b.mesh.rotation.y = t * b.rotSpeed + b.phase;
      b.mesh.visible = sc > 0.002;
    }
  }
}

// ---------------------------------------------------------------------------
// BubbleStream — a steady stream of bubbles blown by Lumi
// ---------------------------------------------------------------------------
export class BubbleStream {
  constructor({ origin = [-0.72, 1.58, 0.62], count = 12, seed = 21, colors = [0xffffff, 0xc5efff, 0xffd6ea, 0xfff3bf] } = {}) {
    const rnd = mulberry32(seed);
    this.group = new THREE.Group();
    this.origin = origin;
    this.count = count;
    this.items = [];
    const geo = new THREE.SphereGeometry(1, 16, 10);
    const hlGeo = new THREE.SphereGeometry(1, 6, 5);
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false });
    for (let i = 0; i < count; i++) {
      const mat = bubbleFilm(colors[Math.floor(rnd() * colors.length)], 0.34);
      const mesh = new THREE.Mesh(geo, mat);
      const hl = new THREE.Mesh(hlGeo, hlMat);
      hl.position.set(-0.3, 0.36, 0.6);
      hl.scale.setScalar(0.22);
      mesh.add(hl);
      mesh.renderOrder = 4;
      const item = {
        mesh,
        phase: i / count + rnd() * 0.05,
        speed: 0.15 + rnd() * 0.06,
        drift: 0.9 + rnd() * 1.9,
        lift: 2.0 + rnd() * 1.2,
        radius: 0.07 + rnd() * 0.16,
        wobble: 0.1 + rnd() * 0.25,
        wobbleSpeed: 1.1 + rnd() * 1.6,
        ph2: rnd() * TAU,
        delay: rnd() * 0.2,
      };
      this.items.push(item);
      this.group.add(mesh);
    }
  }

  update(t, intensity = 1) {
    const [ox, oy, oz] = this.origin;
    if (intensity <= 0.01) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    for (const b of this.items) {
      const cyc = (((t * b.speed + b.phase) % 1) + 1) % 1;
      const life = cyc * 3.6;
      const env = smoothstep(0.0, 0.12, cyc) * (1 - smoothstep(0.82, 1, cyc));
      const x = ox + 0.05 + b.drift * life + Math.sin(t * b.wobbleSpeed + b.ph2) * b.wobble * (0.4 + cyc);
      const y = oy + b.lift * life + 0.22 * Math.sin(t * b.wobbleSpeed * 0.7 + b.ph2) * cyc;
      const sc = b.radius * (0.45 + 0.9 * cyc) * env * (0.35 + 0.65 * intensity);
      b.mesh.position.set(x, y, oz + 0.25 * Math.sin(t * 0.8 + b.ph2) + 0.25 * cyc);
      b.mesh.scale.setScalar(sc);
      b.mesh.visible = sc > 0.003;
    }
  }
}

// ---------------------------------------------------------------------------
// SparkleField — twinkling 4-point stars
// ---------------------------------------------------------------------------
export class SparkleField {
  constructor(opts = {}) {
    const {
      count = 34,
      seed = 11,
      bounds = { x: [-5.2, 5.2], y: [0.5, 5.2], z: [-5.5, 0.2] },
      size = [0.18, 0.48],
      colors = [0xffffff, 0xfff0a8, 0xffd0e4, 0xc8f4ff, 0xe4d4ff],
      additive = true,
    } = opts;
    const rnd = mulberry32(seed);
    this.group = new THREE.Group();
    this.items = [];
    const tex = starSpriteTexture();
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: colors[Math.floor(rnd() * colors.length)],
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        opacity: 0.95,
        toneMapped: false,
      });
      const sp = new THREE.Sprite(mat);
      const base = size[0] + rnd() * (size[1] - size[0]);
      const it = {
        sp,
        base,
        x: bounds.x[0] + rnd() * (bounds.x[1] - bounds.x[0]),
        y: bounds.y[0] + rnd() * (bounds.y[1] - bounds.y[0]),
        z: bounds.z[0] + rnd() * (bounds.z[1] - bounds.z[0]),
        speed: 0.9 + rnd() * 2.2,
        phase: rnd() * TAU,
        rotSpeed: (rnd() - 0.5) * 0.9,
        drift: 0.08 + rnd() * 0.14,
      };
      sp.position.set(it.x, it.y, it.z);
      this.items.push(it);
      this.group.add(sp);
    }
  }

  update(t, boost = 0) {
    for (const it of this.items) {
      const tw = 0.3 + 0.7 * Math.pow(Math.abs(Math.sin(t * it.speed + it.phase)), 1.6);
      const sc = it.base * (0.45 + 0.8 * tw) * (1 + boost * 0.5);
      it.sp.scale.set(sc, sc, 1);
      it.sp.material.rotation = t * it.rotSpeed + it.phase;
      it.sp.material.opacity = 0.5 + 0.5 * tw;
      it.sp.position.y = it.y + Math.sin(t * 0.5 + it.phase) * it.drift;
    }
  }
}

// ---------------------------------------------------------------------------
// NoteField — floating musical notes
// ---------------------------------------------------------------------------
export class NoteField {
  constructor(opts = {}) {
    const {
      count = 7,
      seed = 31,
      bounds = { x: [-4.4, 4.4], y: [1.4, 4.6], z: [-2.6, 0.3] },
      size = [0.34, 0.58],
    } = opts;
    const rnd = mulberry32(seed);
    this.group = new THREE.Group();
    this.items = [];
    const texs = noteTextures();
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: texs[Math.floor(rnd() * texs.length)],
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
        toneMapped: false,
      });
      const sp = new THREE.Sprite(mat);
      const it = {
        sp,
        baseX: bounds.x[0] + rnd() * (bounds.x[1] - bounds.x[0]),
        baseY: bounds.y[0] + rnd() * (bounds.y[1] - bounds.y[0]),
        z: bounds.z[0] + rnd() * (bounds.z[1] - bounds.z[0]),
        size: size[0] + rnd() * (size[1] - size[0]),
        phase: rnd() * TAU,
        speed: 0.35 + rnd() * 0.35,
        sway: 0.2 + rnd() * 0.35,
        rise: 0.25 + rnd() * 0.3,
        tilt: (rnd() - 0.5) * 0.5,
      };
      this.items.push(it);
      this.group.add(sp);
    }
    this.bounds = bounds;
  }

  update(t, intensity = 1) {
    const ySpan = this.bounds.y[1] - this.bounds.y[0] + 1.2;
    this.group.visible = intensity > 0.01;
    if (!this.group.visible) return;
    for (const n of this.items) {
      const cyc = (((t * n.speed * 0.22 + n.phase / TAU) % 1) + 1) % 1;
      const env = smoothstep(0, 0.15, cyc) * (1 - smoothstep(0.8, 1, cyc));
      const y = this.bounds.y[0] - 0.4 + cyc * ySpan;
      n.sp.position.set(
        n.baseX + Math.sin(t * n.speed + n.phase) * n.sway,
        y + Math.sin(t * n.speed * 0.6 + n.phase) * 0.15,
        n.z
      );
      const sc = n.size * env * (0.35 + 0.65 * intensity);
      n.sp.scale.set(sc, sc, 1);
      n.sp.material.rotation = Math.sin(t * n.speed * 0.8 + n.phase) * n.tilt;
      n.sp.visible = sc > 0.01;
    }
  }
}

// ---------------------------------------------------------------------------
// ConfettiSystem — instanced paper confetti with deterministic tumbling
// ---------------------------------------------------------------------------
export class ConfettiSystem {
  constructor({ count = 170, seed = 99, area = { x: [-5.8, 5.8], z: [-3.5, 2.2] }, palette = [0xff6f91, 0xffcc4d, 0x58d6c2, 0x8ecdf7, 0xb99cf6, 0xffa25c, 0xffffff] } = {}) {
    const rnd = mulberry32(seed);
    const geo = new THREE.PlaneGeometry(0.11, 0.068);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.count = count;
    this.items = [];
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const it = {
        baseX: area.x[0] + rnd() * (area.x[1] - area.x[0]),
        baseZ: area.z[0] + rnd() * (area.z[1] - area.z[0]),
        offset: rnd() * 12,
        fall: 1.25 + rnd() * 1.2,
        sway: 0.25 + rnd() * 0.7,
        swayFreq: 0.7 + rnd() * 1.4,
        phase: rnd() * TAU,
        rx: 1.5 + rnd() * 4.5,
        ry: 1.5 + rnd() * 4.5,
        rz: 1.5 + rnd() * 4.5,
        rp: rnd() * TAU,
        size: 0.75 + rnd() * 0.75,
        color: palette[Math.floor(rnd() * palette.length)],
      };
      this.items.push(it);
      this.tmpColor.setHex(it.color);
      this.mesh.setColorAt(i, this.tmpColor);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.lastIntensity = -1;
  }

  update(t, intensity = 1) {
    const topY = 6.4;
    const span = 7.6;
    if (intensity <= 0.005) {
      if (this.lastIntensity > 0.005 || this.lastIntensity < 0) {
        const d = this.dummy;
        d.scale.setScalar(0);
        d.updateMatrix();
        for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, d.matrix);
        this.mesh.instanceMatrix.needsUpdate = true;
      }
      this.lastIntensity = intensity;
      return;
    }
    const d = this.dummy;
    for (let i = 0; i < this.count; i++) {
      const it = this.items[i];
      const cyc = ((((t * it.fall + it.offset) % span) + span) % span) / span;
      const y = topY - cyc * span;
      const env = smoothstep(0.0, 0.05, cyc) * (1 - smoothstep(0.93, 1.0, cyc));
      d.position.set(it.baseX + Math.sin(t * it.swayFreq + it.phase) * it.sway, y, it.baseZ + Math.cos(t * it.swayFreq * 0.8 + it.phase) * 0.35);
      d.rotation.set(t * it.rx + it.rp, t * it.ry + it.phase, t * it.rz);
      const sc = it.size * env * intensity;
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.lastIntensity = intensity;
  }
}

/** Helper to build a soft sky gradient background texture. */
export function skyGradient(stops) {
  return gradientTexture(stops, 16, 512);
}
