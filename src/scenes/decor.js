import * as THREE from 'three';
import { mulberry32 } from './particles.js';

/**
 * Decoración flotante temática (corazones, estrellas, flores, hojas, copos,
 * mariposas, notas, burbujas…) dibujada en sprites 2D para dar a cada
 * episodio una identidad visual propia sin coste de geometría.
 */

function drawGlyph(ctx, kind, size, color) {
  const c = size / 2;
  const r = size * 0.34;
  const white = 'rgba(255,255,255,0.95)';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const withOutline = (fill = color, lw = size * 0.055) => {
    ctx.lineWidth = lw * 2.1;
    ctx.strokeStyle = white;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  if (kind === 'hearts') {
    ctx.beginPath();
    ctx.moveTo(c, c + r * 0.78);
    ctx.bezierCurveTo(c - r * 1.5, c - r * 0.25, c - r * 0.7, c - r * 1.25, c, c - r * 0.42);
    ctx.bezierCurveTo(c + r * 0.7, c - r * 1.25, c + r * 1.5, c - r * 0.25, c, c + r * 0.78);
    ctx.closePath();
    withOutline();
    ctx.beginPath();
    ctx.ellipse(c - r * 0.42, c - r * 0.36, r * 0.22, r * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fill();
    return;
  }
  if (kind === 'stars' || kind === 'sparkles') {
    const pts = kind === 'stars' ? 5 : 4;
    const outer = r * (kind === 'stars' ? 1.06 : 1.2);
    const inner = outer * (kind === 'stars' ? 0.46 : 0.3);
    ctx.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const rr = i % 2 === 0 ? outer : inner;
      const a = (i / (pts * 2)) * Math.PI * 2 - Math.PI / 2;
      const px = c + Math.cos(a) * rr, py = c + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    withOutline(kind === 'sparkles' ? color : '#ffd84d');
    return;
  }
  if (kind === 'flowers') {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.ellipse(c + Math.cos(a) * r * 0.62, c + Math.sin(a) * r * 0.62, r * 0.48, r * 0.36, a, 0, Math.PI * 2);
      withOutline(color, size * 0.04);
    }
    ctx.beginPath();
    ctx.arc(c, c, r * 0.36, 0, Math.PI * 2);
    withOutline('#ffe066', size * 0.04);
    return;
  }
  if (kind === 'leaves') {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(-0.55);
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.quadraticCurveTo(0, -r * 1.05, r * 1.12, 0);
    ctx.quadraticCurveTo(0, r * 1.05, -r, 0);
    ctx.closePath();
    withOutline(color);
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, 0);
    ctx.lineTo(r * 0.9, 0);
    ctx.lineWidth = size * 0.045;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (kind === 'snow') {
    ctx.strokeStyle = white;
    ctx.lineWidth = size * 0.085;
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((i / 6) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r * 1.12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.62);
      ctx.lineTo(-r * 0.3, -r * 0.88);
      ctx.moveTo(0, -r * 0.62);
      ctx.lineTo(r * 0.3, -r * 0.88);
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(126,196,255,0.9)';
    ctx.lineWidth = size * 0.04;
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((i / 6) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r * 1.02);
      ctx.stroke();
      ctx.restore();
    }
    return;
  }
  if (kind === 'butterflies') {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(-0.25);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * r * 0.52, -r * 0.32, r * 0.58, r * 0.44, s * 0.5, 0, Math.PI * 2);
      withOutline(color, size * 0.04);
      ctx.beginPath();
      ctx.ellipse(s * r * 0.42, r * 0.38, r * 0.4, r * 0.34, -s * 0.4, 0, Math.PI * 2);
      withOutline(color, size * 0.04);
      ctx.beginPath();
      ctx.arc(s * r * 0.6, -r * 0.3, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.13, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5b2b6b';
    ctx.fill();
    ctx.restore();
    return;
  }
  if (kind === 'notes') {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(-0.12);
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, r * 0.5, r * 0.42, r * 0.31, -0.35, 0, Math.PI * 2);
    withOutline(color, size * 0.045);
    ctx.beginPath();
    ctx.moveTo(r * 0.03, r * 0.42);
    ctx.lineTo(r * 0.03, -r * 0.95);
    ctx.quadraticCurveTo(r * 0.5, -r * 0.75, r * 0.72, -r * 0.32);
    ctx.lineWidth = size * 0.09;
    ctx.strokeStyle = white;
    ctx.stroke();
    ctx.lineWidth = size * 0.045;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
    return;
  }
  // bubbles (y respaldo)
  const g = ctx.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.08, c, c, r);
  g.addColorStop(0, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.35, color);
  g.addColorStop(1, color);
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = size * 0.06;
  ctx.strokeStyle = white;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c - r * 0.34, c - r * 0.36, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fill();
}

function glyphTexture(kind, color) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawGlyph(ctx, kind, size, color);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export class DecorField {
  constructor({ decor = 'bubbles', colors = [], seed = 1, count = 14 } = {}) {
    const rnd = mulberry32((seed % 100000) + 17);
    const kind = ['hearts', 'stars', 'notes', 'bubbles', 'flowers', 'snow', 'sparkles', 'leaves', 'butterflies'].includes(decor) ? decor : 'bubbles';
    const palette = (colors?.length ? colors : ['#ff6b8a', '#ffc93c', '#3fa9f5', '#38c98f', '#b07cff', '#ff8f4d']);
    // Una textura por color (se reutiliza entre sprites del mismo color).
    const texCache = new Map();
    for (const c of palette) texCache.set(c, glyphTexture(kind, c));

    this.group = new THREE.Group();
    this.group.name = `Decor:${kind}`;
    this.items = [];
    for (let i = 0; i < count; i++) {
      const col = palette[i % palette.length];
      const mat = new THREE.SpriteMaterial({
        map: texCache.get(col),
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(mat);
      // Zona visible: laterales y parte superior, evitando tapar a los personajes.
      let x = -5.0 + rnd() * 10.0;
      let y = 0.9 + rnd() * 4.6;
      if (Math.abs(x) < 1.85 && y < 2.8) {
        x = (x < 0 ? -1 : 1) * (2.1 + rnd() * 2.4);
        y = 1.3 + rnd() * 4.0;
      }
      const z = -3.2 + rnd() * 2.6;
      const base = 0.26 + rnd() * 0.3;
      const item = {
        sprite, baseX: x, baseY: y, z,
        base, phase: rnd() * Math.PI * 2, speed: 0.55 + rnd() * 0.7,
        drift: 0.25 + rnd() * 0.45, spin: (rnd() - 0.5) * 0.7, rot0: (rnd() - 0.5) * 0.5,
        twinkle: rnd() * Math.PI * 2,
      };
      sprite.position.set(x, y, z);
      this.items.push(item);
      this.group.add(sprite);
      // Segunda pasada: copias pequeñas más lejanas para profundidad.
      if (i < Math.floor(count / 2)) {
        const mat2 = new THREE.SpriteMaterial({ map: texCache.get(palette[(i + 2) % palette.length]), transparent: true, depthWrite: false, opacity: 0.9, toneMapped: false });
        const sp2 = new THREE.Sprite(mat2);
        const x2 = -5.4 + rnd() * 10.8;
        const y2 = 1.2 + rnd() * 4.8;
        const it2 = {
          sprite: sp2, baseX: x2, baseY: y2, z: -4.6 - rnd() * 1.6,
          base: base * 0.62, phase: rnd() * Math.PI * 2, speed: 0.4 + rnd() * 0.5,
          drift: 0.2 + rnd() * 0.3, spin: (rnd() - 0.5) * 0.5, rot0: (rnd() - 0.5) * 0.6,
          twinkle: rnd() * Math.PI * 2, far: true,
        };
        sp2.position.set(x2, y2, it2.z);
        this.items.push(it2);
        this.group.add(sp2);
      }
    }
  }

  update(t, strength = 1) {
    const vis = strength > 0.03;
    this.group.visible = vis;
    if (!vis) return;
    for (const it of this.items) {
      const tw = 0.78 + 0.22 * Math.sin(t * 1.7 + it.twinkle);
      const s = it.base * (0.85 + 0.15 * strength) * (it.far ? 0.9 : 1);
      it.sprite.scale.set(s, s, 1);
      it.sprite.position.set(
        it.baseX + Math.sin(t * it.drift + it.phase) * 0.38,
        it.baseY + Math.sin(t * it.speed + it.phase) * 0.24,
        it.z,
      );
      it.sprite.material.rotation = it.rot0 + Math.sin(t * it.spin + it.phase) * 0.3;
      // la opacidad se ajusta por sprite (los sprites lejanos comparten textura, no material)
      it.sprite.material.opacity = Math.min(1, 0.82 * tw * (it.far ? 0.8 : 1) * Math.min(1.15, strength));
    }
  }
}
