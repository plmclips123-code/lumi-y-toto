import * as THREE from 'three';
import { World } from './scenes/world.js';
import { Lumi } from './characters/lumi.js';
import { Toto } from './characters/toto.js';
import { Choreography } from './choreography.js';
import { normalizeTheme } from './scenes/theme.js';

const W = 1280;
const H = 720;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function hexOf(value, fallback = '#ff6f91') {
  const s = String(value ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : /^#[0-9a-fA-F]{3}$/.test(s) ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : fallback;
}
function mixHex(a, b, k = 0.5) {
  const A = hexOf(a), B = hexOf(b);
  const ch = (h, sh) => parseInt(h.slice(1 + sh, 3 + sh), 16);
  const m = (sh) => Math.round(ch(A, sh) + (ch(B, sh) - ch(A, sh)) * k).toString(16).padStart(2, '0');
  return `#${m(0)}${m(2)}${m(4)}`;
}
function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}
function fitFont(ctx, text, weight, family, maxW, start, min, step = 4) {
  let s = start;
  for (;;) {
    ctx.font = `${weight} ${s}px ${family}`;
    if (s <= min || ctx.measureText(text).width <= maxW) break;
    s -= step;
  }
  return s;
}

/** Tipo de composición para la miniatura (cada episodio usa una diferente). */
const COMPOSITIONS = [
  { name: 'hero-center', w: 0.6, h: 1.0, cam: [0, 1.4, 6.2], look: [0, 1.5, 0], fov: 42, flip: false },
  { name: 'hero-left', w: 0.55, h: 1.0, cam: [-2.2, 1.6, 6.5], look: [1.2, 1.4, 0], fov: 40, flip: false },
  { name: 'hero-right', w: 0.55, h: 1.0, cam: [2.2, 1.6, 6.5], look: [-1.2, 1.4, 0], fov: 40, flip: true },
  { name: 'jump', w: 0.7, h: 1.0, cam: [0, 2.0, 6.0], look: [0, 1.8, 0], fov: 45, flip: false },
  { name: 'closeup', w: 0.85, h: 0.9, cam: [0, 1.2, 4.8], look: [0, 1.3, 0], fov: 50, flip: false },
];

/** Elementos temáticos por topic (id del tema). */
const THEME_ELEMENTS = {
  conejito:   { name: 'conejito', color: '#ff5f7e', count: 3, icon: '🐰', bg: 'garden' },
  osito:      { name: 'oso', color: '#ffb703', count: 3, icon: '🧸', bg: 'playhouse' },
  pajarito:   { name: 'pajaro', color: '#26b6ad', count: 4, icon: '🐦', bg: 'sky' },
  patito:     { name: 'pato', color: '#ffd166', count: 3, icon: '🐤', bg: 'garden' },
  gatito:     { name: 'gato', color: '#ff5f7e', count: 3, icon: '🐱', bg: 'playhouse' },
  perrito:    { name: 'perro', color: '#ff9f1c', count: 3, icon: '🐶', bg: 'garden' },
  ranita:     { name: 'rana', color: '#3ddc84', count: 4, icon: '🐸', bg: 'sky' },
  abejita:    { name: 'abeja', color: '#ffd166', count: 5, icon: '🐝', bg: 'garden' },
  mariposa:   { name: 'mariposa', color: '#ff5f7e', count: 6, icon: '🦋', bg: 'sky' },
  delfin:     { name: 'delfin', color: '#3a86ff', count: 3, icon: '🐬', bg: 'sky' },
  ballena:    { name: 'ballena', color: '#3a86ff', count: 3, icon: '🐳', bg: 'sky' },
  pingüino:   { name: 'pingüino', color: '#3a86ff', count: 3, icon: '🐧', bg: 'playhouse' },
  leon:       { name: 'leon', color: '#ff9f1c', count: 2, icon: '🦁', bg: 'garden' },
  elefante:   { name: 'elefante', color: '#ff9f1c', count: 2, icon: '🐘', bg: 'garden' },
  tortuga:    { name: 'tortuga', color: '#3ddc84', count: 2, icon: '🐢', bg: 'garden' },
  dinosaurio: { name: 'dino', color: '#ff5f7e', count: 3, icon: '🦕', bg: 'garden' },
  dragón:     { name: 'dragon', color: '#ff5f7e', count: 2, icon: '🐉', bg: 'playhouse' },
  hadita:     { name: 'hada', color: '#ffd166', count: 4, icon: '🧚', bg: 'sky' },
  unicornio:  { name: 'unicornio', color: '#b99cf6', count: 2, icon: '🦄', bg: 'sky' },
  robotito:   { name: 'robot', color: '#3a86ff', count: 3, icon: '🤖', bg: 'playhouse' },
  cohete:     { name: 'cohete', color: '#ff9f1c', count: 3, icon: '🚀', bg: 'sky' },
  planeta:    { name: 'planeta', color: '#b99cf6', count: 4, icon: '🪐', bg: 'sky' },
  monstruito: { name: 'monstruo', color: '#ff5f7e', count: 3, icon: '👾', bg: 'playhouse' },
  florecita:  { name: 'flor', color: '#ff5f7e', count: 5, icon: '🌸', bg: 'garden' },
  arbolito:   { name: 'arbol', color: '#3ddc84', count: 3, icon: '🌳', bg: 'garden' },
  hojita:     { name: 'hoja', color: '#ff9f1c', count: 6, icon: '🍂', bg: 'sky' },
  estrellita: { name: 'estrella', color: '#ffd166', count: 6, icon: '⭐', bg: 'sky' },
  lunita:     { name: 'luna', color: '#b99cf6', count: 3, icon: '🌙', bg: 'sky' },
  solecito:   { name: 'sol', color: '#ffd166', count: 3, icon: '☀️', bg: 'garden' },
  nubecita:   { name: 'nube', color: '#3a86ff', count: 4, icon: '☁️', bg: 'sky' },
  gotita:     { name: 'gotita', color: '#3a86ff', count: 5, icon: '💧', bg: 'sky' },
  copito:     { name: 'nieve', color: '#ffffff', count: 6, icon: '❄️', bg: 'sky' },
  olita:      { name: 'ola', color: '#3a86ff', count: 4, icon: '🌊', bg: 'garden' },
  globito:    { name: 'globo', color: '#ff5f7e', count: 5, icon: '🎈', bg: 'playhouse' },
  burbujita:  { name: 'burbuja', color: '#26b6ad', count: 6, icon: '🫧', bg: 'sky' },
  crayón:     { name: 'crayon', color: '#ff5f7e', count: 5, icon: '🖍️', bg: 'playhouse' },
  círculo:    { name: 'circulo', color: '#ffd166', count: 5, icon: '⭕', bg: 'playhouse' },
  cuadradito: { name: 'cuadrado', color: '#3a86ff', count: 4, icon: '🟦', bg: 'playhouse' },
  triángulo:  { name: 'triangulo', color: '#ff5f7e', count: 4, icon: '🔺', bg: 'playhouse' },
  corazón:    { name: 'corazon', color: '#ff5f7e', count: 5, icon: '❤️', bg: 'garden' },
  trompito:   { name: 'trompo', color: '#ffd166', count: 3, icon: '🪀', bg: 'garden' },
  manitas:    { name: 'manos', color: '#3a86ff', count: 2, icon: '👐', bg: 'playhouse' },
  piececitos: { name: 'pies', color: '#ff9f1c', count: 2, icon: '🦶', bg: 'garden' },
  ojitos:     { name: 'ojos', color: '#b99cf6', count: 4, icon: '👀', bg: 'playhouse' },
  sonrisa:    { name: 'sonrisa', color: '#ffd166', count: 2, icon: '😊', bg: 'garden' },
  cepillo:    { name: 'cepillo', color: '#3ddc84', count: 3, icon: '🪥', bg: 'playhouse' },
  jabón:      { name: 'jabon', color: '#26b6ad', count: 4, icon: '🧼', bg: 'playhouse' },
  pijama:     { name: 'pijama', color: '#b99cf6', count: 2, icon: '🛌', bg: 'playhouse' },
  almohada:   { name: 'almohada', color: '#ffd166', count: 2, icon: '🛏️', bg: 'playhouse' },
  abrazo:     { name: 'abrazo', color: '#ff5f7e', count: 2, icon: '🤗', bg: 'garden' },
  besito:     { name: 'beso', color: '#ff5f7e', count: 2, icon: '😘', bg: 'sky' },
  risa:       { name: 'risa', color: '#ffd166', count: 4, icon: '😄', bg: 'garden' },
  amigo:      { name: 'amigo', color: '#ff5f7e', count: 4, icon: '🤝', bg: 'garden' },
  manzana:    { name: 'manzana', color: '#ff5f7e', count: 3, icon: '🍎', bg: 'garden' },
  plátano:    { name: 'platano', color: '#ffd166', count: 3, icon: '🍌', bg: 'garden' },
  fresita:    { name: 'fresa', color: '#ff5f7e', count: 3, icon: '🍓', bg: 'garden' },
  sopita:     { name: 'sopa', color: '#ff9f1c', count: 4, icon: '🍲', bg: 'playhouse' },
  panecito:   { name: 'pan', color: '#ffd166', count: 3, icon: '🥖', bg: 'playhouse' },
  heladito:   { name: 'helado', color: '#b99cf6', count: 3, icon: '🍦', bg: 'garden' },
};

const TOPICS_FALLBACK = { name: 'elemento', color: '#ffd166', count: 4, icon: '✨', bg: 'garden' };

/** Letras tipo pegatina: sombra, borde oscuro, borde blanco y relleno con degradado. */
function drawSticker(ctx, text, x, y, { weight = 800, size = 120, family = '"Baloo 2", Fredoka, sans-serif', fill = '#ff5f7e', align = 'left', rot = 0, wobble = 0, seed = 1 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const chars = [...text];
  const ws = chars.map((c) => ctx.measureText(c).width);
  const total = ws.reduce((a, b) => a + b, 0);
  let cx = align === 'center' ? -total / 2 : 0;
  ctx.font = `${weight} ${size}px ${family}`;
  chars.forEach((c, i) => {
    const w = ws[i];
    if (c !== ' ') {
      const dy = wobble ? Math.sin(i * 1.35 + seed * 0.7) * wobble : 0;
      const dx = cx;
      // sombra proyectada
      ctx.fillStyle = 'rgba(42, 14, 58, 0.34)';
      ctx.strokeStyle = 'rgba(42, 14, 58, 0.34)';
      ctx.lineWidth = size * 0.26;
      ctx.strokeText(c, dx + size * 0.045, dy + size * 0.085);
      ctx.fillText(c, dx + size * 0.045, dy + size * 0.085);
      // borde oscuro
      ctx.strokeStyle = '#3a1750';
      ctx.lineWidth = size * 0.27;
      ctx.strokeText(c, dx, dy);
      // borde blanco
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = size * 0.19;
      ctx.strokeText(c, dx, dy);
      // relleno
      const g = ctx.createLinearGradient(0, dy - size * 0.82, 0, dy + size * 0.05);
      g.addColorStop(0, mixHex(fill, '#ffffff', 0.42));
      g.addColorStop(0.55, fill);
      g.addColorStop(1, mixHex(fill, '#000000', 0.08));
      ctx.fillStyle = g;
      ctx.fillText(c, dx, dy);
    }
    cx += w;
  });
  ctx.restore();
  return total;
}

function drawSparkle(ctx, x, y, r, color, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr2 = i % 2 === 0 ? r : r * 0.34;
    const a = (i / 8) * Math.PI * 2;
    const px = Math.cos(a) * rr2, py = Math.sin(a) * rr2;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(3, r * 0.16);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

async function boot() {
  const data = await fetch('/assets/thumb.json', { cache: 'no-store' }).then((r) => {
    if (!r.ok) throw new Error('No se pudo cargar thumb.json');
    return r.json();
  });
  const params = new URLSearchParams(location.search);
  const lite = params.get('lite') === '1';

  if (document.fonts && document.fonts.load) {
    try {
      await Promise.all([
        document.fonts.load('800 140px "Baloo 2"'),
        document.fonts.load('700 70px "Baloo 2"'),
        document.fonts.load('700 60px Fredoka'),
        document.fonts.load('600 35px Fredoka'),
      ]);
      await document.fonts.ready;
    } catch { /* fuentes de respaldo */ }
  }

  const thumb = data.thumbnail ?? {};
  const theme = normalizeTheme({ ...(data.theme ?? {}), decor: data.theme?.decor ?? data.decor ?? 'bubbles' });
  const seed = Number(data.seed ?? 1) || 1;
  const topicId = data.topic || 'conejito';
  const topicEmoji = data.topicEmoji || '✨';
  const topicTag = data.topicTag || '';

  // Elemento temático para esta miniatura
  const themeEl = THEME_ELEMENTS[topicId] || TOPICS_FALLBACK;

  // Seleccionar composición basada en seed para variedad
  const comp = COMPOSITIONS[seed % COMPOSITIONS.length];
  const compIdx = seed % COMPOSITIONS.length;

  // Colores vibrantes de la paleta del episodio (siempre cambian)
  const pal = {
    accent: hexOf(theme.accent, '#ff6f91'),
    ink: hexOf(theme.ink, '#3d1a4d'),
    b0: hexOf(theme.bubbles[0], '#ff6f91'),
    b1: hexOf(theme.bubbles[1], '#ffb02e'),
    b2: hexOf(theme.bubbles[2], '#26b6ad'),
    b3: hexOf(theme.bubbles[3], '#8b6ff0'),
    b4: hexOf(theme.bubbles[4], '#3f93e6'),
    b5: hexOf(theme.bubbles[5], '#ff9f1c'),
  };

  const bgEnv = themeEl.bg;

  // ---------------- Escena 3D ----------------
  const bg = document.getElementById('thumb-bg');
  const world = new World(bg, { theme, seed, lite });
  const lumi = new Lumi();
  const toto = new Toto();
  world.scene.add(lumi.root, toto.root);

  // Pose dinámica basada en composición y seed
  const poseT = 1.8 + ((seed % 13) * 0.05);
  const { lumi: lp, toto: tp } = new Choreography({
    duration: 20,
    envelopeHz: 50,
    envelope: new Array(20 * 50 + 2).fill(0.85),
    sections: [{ id: 'chorus3', label: 'Coro', scene: bgEnv, start: 0, end: 20 }],
    lines: [],
    events: { countBells: [], claps: [], freeze: { start: 100, hit: 100.5, end: 101 }, verse2Colors: [], bridgeColors: [] },
    beatPeriod: 0.5,
    beatOffset: 0.08,
    seed,
  }).states(poseT);

  // Variar la expresión de la boca según el seed (más exagerada para miniatura)
  const mouthOpen = 0.55 + 0.35 * Math.sin(seed * 2.1);
  const mouthSmile = 0.85 + 0.1 * Math.cos(seed * 1.3);

  Object.assign(lp, {
    jump: comp.name === 'jump' ? 0.55 : 0.2,
    bob: 0.08,
    squash: -0.04,
    lean: 0.08 * (comp.flip ? -1 : 1),
    bodyTurn: 0.14 * (comp.flip ? -1 : 1),
    headTilt: 0.12 * (comp.flip ? -1 : 1),
    headNod: -0.04,
    headTurn: 0.08 * (comp.flip ? -1 : 1),
    look: { x: 0.08 * (comp.flip ? -1 : 1), y: 0.3 },
    blink: 0,
    smileEyes: 0.88,
    browRaise: 0.85,
    showWand: seed % 3 === 0,
    rootYaw: 0.08 * (comp.flip ? -1 : 1),
    arms: {
      R: { raise: 2.1 + 0.25 * Math.sin(seed * 1.5), fwd: 0.25, wave: 0.85 + 0.35 * Math.sin(seed * 2), twist: 0.15 * (comp.flip ? -1 : 1) },
      L: { raise: 1.8 + 0.2 * Math.cos(seed * 1.1), fwd: 0.3, wave: 0.65 + 0.35 * Math.cos(seed * 1.7), twist: -0.15 * (comp.flip ? -1 : 1) },
    },
    mouth: { open: mouthOpen, smile: mouthSmile, width: 1.05, pucker: 0 },
  });

  Object.assign(tp, {
    jump: comp.name === 'jump' ? 0.5 : 0.2,
    bob: 0.05,
    squash: -0.04,
    lean: -0.05 * (comp.flip ? -1 : 1),
    bodyTurn: -0.1 * (comp.flip ? -1 : 1),
    headTilt: -0.06 * (comp.flip ? -1 : 1),
    look: { x: -0.04 * (comp.flip ? -1 : 1), y: 0.29 },
    blink: 0,
    smileEyes: 0.85,
    browRaise: 0.7,
    wings: 0.95,
    flapT: poseT,
    antennaSway: 0.15,
    antennaNod: -0.03,
    tailWag: 0.4,
    tailLift: 0.2,
    bulbPulse: 0.8,
    rootYaw: -0.05 * (comp.flip ? -1 : 1),
    arms: {
      R: { raise: 1.85 + 0.15 * Math.cos(seed * 1.2), fwd: 0.25, wave: 0.7 + 0.25 * Math.cos(seed * 2.3), twist: 0 },
      L: { raise: 1.7 + 0.1 * Math.sin(seed * 1.4), fwd: 0.25, wave: 0.6 + 0.25 * Math.sin(seed * 1.9), twist: 0 },
    },
    mouth: { open: mouthOpen * 0.95, smile: mouthSmile + 0.08, width: 1.03, pucker: 0 },
  });

  // Cámara variada por composición (evita distorsión, FOV controlado)
  const camPos = [comp.cam[0] * (comp.flip ? -1 : 1), comp.cam[1], comp.cam[2]];
  const camLook = [comp.look[0] * (comp.flip ? -1 : 1), comp.look[1], comp.look[2]];
  const state = {
    env: bgEnv,
    camera: { pos: camPos, look: camLook, fov: comp.fov, punch: 0, roll: 0, zoom: 0 },
    pulse: 0.4,
    shake: 0,
    bubbles: { intensity: 1.4, count: 1.6 },
    sparkle: 1.0,
    sparkleIntensity: 1.3,
    notes: 0.95,
    stream: 0.8,
    streamOrigin: [-0.3, 2.1, 0.8],
    confetti: 0.45,
    decor: 1.2,
    colorBubbles: [],
  };
  const thumbT = 1.5;
  world.update(thumbT, state);
  lumi.update(thumbT, lp);
  toto.update(thumbT, tp);
  world.render(null);

  // ---------------- Rótulo 2D variado ----------------
  const fg = document.getElementById('thumb-fg');
  const ctx = fg.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  // Fondo dinámico basado en la paleta del episodio (siempre diferente)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  const c1 = mixHex(pal.b0, '#ffffff', 0.35);
  const c2 = mixHex(pal.b3, '#ffffff', 0.25);
  const c3 = mixHex(pal.b5, '#ffffff', 0.4);
  bgGrad.addColorStop(0, c1);
  bgGrad.addColorStop(0.5, c2);
  bgGrad.addColorStop(1, c3);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Patrón de burbujas flotantes decorativas (varía por seed)
  const bubbleCount = 6 + (seed % 5);
  for (let i = 0; i < bubbleCount; i++) {
    const bx = (seed * 137 + i * 211) % W;
    const by = (seed * 73 + i * 149) % H;
    const br = 14 + (seed * 11 + i * 7) % 30;
    const col = i % 2 === 0 ? mixHex(pal.b0, '#ffffff', 0.5) : mixHex(pal.b2, '#ffffff', 0.5);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.35 + (i % 3) * 0.15;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
  }

  // Elemento temático grande (emoji del tema conectado con la canción)
  const elementSize = 120 + (seed % 50);
  const elemX = comp.flip ? 60 : W - 60 - elementSize;
  const elemY = H - elementSize - 40 - (seed % 40);
  ctx.save();
  ctx.translate(elemX + elementSize / 2, elemY + elementSize / 2);
  ctx.rotate((seed % 7) * 0.12 - 0.4);
  ctx.scale(0.85 + (seed % 10) * 0.02, 0.85 + (seed % 10) * 0.02);
  ctx.font = `${elementSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(42, 14, 58, 0.25)';
  ctx.fillText(topicEmoji, 4, 4);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#3a1750';
  ctx.lineWidth = 5;
  ctx.strokeText(topicEmoji, 0, 0);
  ctx.fillStyle = themeEl.color;
  ctx.fillText(topicEmoji, 0, 0);
  ctx.restore();

  // Resplandor cálido inferior para separar a los personajes del fondo
  const glow = ctx.createLinearGradient(0, H * 0.4, 0, H);
  glow.addColorStop(0, 'rgba(30, 8, 48, 0.15)');
  glow.addColorStop(0.55, 'rgba(30, 8, 48, 0.0)');
  glow.addColorStop(1, 'rgba(30, 8, 48, 0.30)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Destellos decorativos variados
  const spCount = 8 + (seed % 6);
  for (let i = 0; i < spCount; i++) {
    const sx = (seed * 291 + i * 163) % W;
    const sy = (seed * 89 + i * 127) % H;
    const sr = 12 + (seed * 31 + i * 11) % 24;
    const col = i % 3 === 0 ? pal.b1 : i % 3 === 1 ? pal.b0 : pal.b4;
    drawSparkle(ctx, sx, sy, sr, col, (seed + i) * 0.4);
  }

  // Píldora superior con el "eyebrow"
  const eyebrow = String(thumb.eyebrow || data.eyebrow || 'CANCIÓN INFANTIL ORIGINAL').toUpperCase();
  ctx.font = '700 28px Fredoka, "Baloo 2", sans-serif';
  const ew = ctx.measureText(eyebrow).width;
  const pillW = ew + 64;
  const pillX = 40;
  const pillY = 20;
  const pillH = 52;
  ctx.save();
  ctx.shadowColor = 'rgba(40, 12, 56, 0.35)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  rr(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = 'rgba(255, 252, 246, 0.97)';
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 5;
  ctx.strokeStyle = pal.accent;
  rr(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.stroke();
  ctx.font = '700 28px Fredoka, "Baloo 2", sans-serif';
  ctx.fillStyle = mixHex(pal.accent, '#2a0c3a', 0.35);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(eyebrow, pillX + 32, pillY + pillH / 2 + 1);

  // Línea grande - TÍTULO LLAMATIVO (máximo 2 palabras para legibilidad en miniatura)
  const bigTextRaw = String(thumb.big || data.title || 'LUMI Y TOTO').toUpperCase();
  const bigWords = bigTextRaw.split(/\s+/).filter(Boolean);
  const bigText = bigWords.slice(0, 2).join(' ');
  const bigSize = fitFont(ctx, bigText, 800, '"Baloo 2", Fredoka, sans-serif', 1150, 150, 80, 5);
  const bigBase = pillY + pillH + bigSize * 0.88 + 12;
  drawSticker(ctx, bigText, 42, bigBase, {
    weight: 800, size: bigSize, fill: bigColor(theme), rot: -0.025, wobble: bigSize * 0.05, seed,
  });

  // Línea pequeña - subtema conectado
  const smallText = String(thumb.small || themeEl.name.toUpperCase()).toUpperCase();
  let smallBase = bigBase + 85;
  if (smallText) {
    const smallSize = fitFont(ctx, smallText, 700, '"Baloo 2", Fredoka, sans-serif', 1100, 85, 48, 5);
    smallBase = bigBase + smallSize * 1.05 + 10;
    drawSticker(ctx, smallText, 62, smallBase, {
      weight: 700, size: smallSize, fill: smallColor(theme), rot: -0.015, wobble: smallSize * 0.045, seed: seed + 9,
    });
  }

  // Insignia del canal (abajo a la derecha)
  const corner = String(thumb.corner || 'LUMI Y TOTO').toUpperCase();
  ctx.font = '800 46px "Baloo 2", Fredoka, sans-serif';
  const cw = ctx.measureText(corner).width;
  const badgeW = cw + 128;
  const badgeH = 86;
  const bx = W - 44 - badgeW;
  const by = H - 44 - badgeH;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-0.02);
  ctx.shadowColor = 'rgba(40, 12, 56, 0.45)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  rr(ctx, 0, 0, badgeW, badgeH, badgeH / 2);
  const bgGrad2 = ctx.createLinearGradient(0, 0, badgeW, 0);
  bgGrad2.addColorStop(0, pal.b0);
  bgGrad2.addColorStop(0.55, mixHex(pal.b0, pal.b4, 0.6));
  bgGrad2.addColorStop(1, pal.b2);
  ctx.fillStyle = bgGrad2;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-0.02);
  rr(ctx, 0, 0, badgeW, badgeH, badgeH / 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  // icono de play
  const ix = 22;
  const iy = (badgeH - 50) / 2;
  rr(ctx, ix, iy, 68, 50, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.fillStyle = '#ff3f62';
  ctx.beginPath();
  ctx.moveTo(ix + 26, iy + 12);
  ctx.lineTo(ix + 26, iy + 38);
  ctx.lineTo(ix + 49, iy + 25);
  ctx.closePath();
  ctx.fill();
  // texto
  ctx.font = '800 46px "Baloo 2", Fredoka, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#3a1750';
  ctx.strokeText(corner, 106, badgeH / 2 + 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(corner, 106, badgeH / 2 + 4);
  ctx.restore();

  // Burbujitas de acento variadas
  const bubs = [
    [W - 60, 70, 38, mixHex(pal.b2, '#ffffff', 0.45)],
    [50, H - 60, 30, mixHex(pal.b1, '#ffffff', 0.35)],
    [W - 100, 340, 22, mixHex(pal.b0, '#ffffff', 0.5)],
    [660, H - 40, 18, '#ffffff'],
    [W - 140, H - 90, 28, mixHex(pal.b3, '#ffffff', 0.4)],
    [100, 200, 24, mixHex(pal.b5, '#ffffff', 0.4)],
  ];
  for (const [ux, uy, ur, col] of bubs) {
    ctx.beginPath();
    ctx.arc(ux, uy, ur, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ux - ur * 0.3, uy - ur * 0.32, ur * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fill();
  }

  window.__thumb = { data, bigSize, smallBase };
  window.__thumbReady = true;
}

boot().catch((err) => {
  console.error(err);
  window.__thumbError = String(err?.stack || err);
  const fg = document.getElementById('thumb-fg');
  if (fg) {
    const ctx = fg.getContext('2d');
    ctx.fillStyle = '#3a1750';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.font = '700 28px sans-serif';
    ctx.fillText('Error: ' + (err?.message || err), 40, 80);
  }
});

function bigColor(theme) {
  return hexOf(theme.accent, '#ff6f91');
}

function smallColor(theme) {
  return hexOf(theme.bubbles[1], '#ffb02e');
}
