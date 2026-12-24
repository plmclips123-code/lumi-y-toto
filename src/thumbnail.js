import * as THREE from 'three';
import { World } from './scenes/world.js';
import { Lumi } from './characters/lumi.js';
import { Toto } from './characters/toto.js';
import { Choreography } from './choreography.js';
import { normalizeTheme } from './scenes/theme.js';

/**
 * Generador de miniaturas (1280×720): escena 3D con Lumi y Toto en pose
 * festiva + rótulo "sticker" gigante con el título del episodio y la insignia
 * del canal. La página se captura como JPEG desde `render_thumbnail.mjs`.
 */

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
        document.fonts.load('800 120px "Baloo 2"'),
        document.fonts.load('700 60px "Baloo 2"'),
        document.fonts.load('700 40px Fredoka'),
        document.fonts.load('600 30px Fredoka'),
      ]);
      await document.fonts.ready;
    } catch { /* fuentes de respaldo */ }
  }

  const thumb = data.thumbnail ?? {};
  const theme = normalizeTheme({ ...(data.theme ?? {}), decor: data.theme?.decor ?? data.decor ?? 'bubbles' });
  const seed = Number(data.seed ?? 1) || 1;

  // ---------------- Escena 3D ----------------
  const bg = document.getElementById('thumb-bg');
  const world = new World(bg, { theme, seed, lite });
  const lumi = new Lumi();
  const toto = new Toto();
  world.scene.add(lumi.root, toto.root);

  // Pose festiva: usamos la coreografía genérica en modo coro final sin letra
  // (baile en los cuatro entornos) y reforzamos brazos/alas para la miniatura.
  const fakeMeta = {
    duration: 20,
    envelopeHz: 50,
    envelope: new Array(20 * 50 + 2).fill(0.82),
    sections: [{ id: 'chorus3', label: 'Coro final', scene: 'finale', start: 0, end: 20 }],
    lines: [],
    events: { countBells: [], claps: [], freeze: { start: 100, hit: 100.5, end: 101 }, verse2Colors: [], bridgeColors: [] },
    beatPeriod: 0.5,
    beatOffset: 0.08,
    seed,
  };
  const choreo = new Choreography(fakeMeta);
  const poseT = 2.02 + ((seed % 11) * 0.031);
  const { lumi: lp, toto: tp } = choreo.states(poseT);

  const waveL = (k = 0) => 0.55 + 0.35 * Math.sin(poseT * 6 + k);
  Object.assign(lp, {
    jump: 0.2, bob: 0, squash: -0.04, lean: 0.06 + 0.02 * Math.sin(seed),
    bodyTurn: 0.16, headTilt: 0.1, headNod: -0.04, headTurn: 0.04,
    look: { x: 0.08, y: 0.25 }, blink: 0, smileEyes: 0.78, browRaise: 0.72,
    showWand: true, rootYaw: 0.06,
    arms: {
      R: { raise: 2.05 + 0.1 * Math.sin(seed * 1.7), fwd: 0.2, wave: 0.75 + 0.3 * waveL(0), twist: 0.1 },
      L: { raise: 1.7 + 0.12 * Math.cos(seed * 1.3), fwd: 0.25, wave: 0.55 + 0.3 * waveL(1), twist: -0.1 },
    },
    mouth: { open: 0.52, smile: 0.78, width: 1.04, pucker: 0 },
  });
  Object.assign(tp, {
    jump: 0.34, bob: 0, squash: -0.05, lean: -0.07, bodyTurn: -0.14,
    headTilt: -0.08, look: { x: -0.06, y: 0.26 }, blink: 0, smileEyes: 0.8, browRaise: 0.68,
    wings: 0.98, flapT: poseT, antennaSway: 0.2, antennaNod: -0.05, tailWag: 0.45, tailLift: 0.26, bulbPulse: 0.85, rootYaw: -0.06,
    arms: {
      R: { raise: 1.95 + 0.1 * Math.cos(seed * 0.9), fwd: 0.25, wave: 0.7 + 0.25 * waveL(2), twist: 0 },
      L: { raise: 1.8 + 0.1 * Math.sin(seed * 1.1), fwd: 0.25, wave: 0.6 + 0.25 * waveL(3), twist: 0 },
    },
    mouth: { open: 0.44, smile: 0.86, width: 1.02, pucker: 0 },
  });

  const t = 3.37;
  const state = {
    env: 'finale',
    camera: { pos: [-1.02, 2.1, 6.75], look: [0.44, 1.86, 0], fov: 39, punch: 0, roll: 0, zoom: 0 },
    pulse: 0.35,
    shake: 0,
    bubbles: { intensity: 1.3, count: 1.5 },
    sparkle: 0.95,
    sparkleIntensity: 1.25,
    notes: 0.9,
    stream: 0.72,
    streamOrigin: [-0.4, 2.02, 0.72],
    confetti: 0.35,
    decor: 1.15,
    colorBubbles: [],
  };
  world.update(t, state);
  lumi.update(t, lp);
  toto.update(t, tp);
  world.render(null);

  // ---------------- Rótulo 2D ----------------
  const fg = document.getElementById('thumb-fg');
  const ctx = fg.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const pal = {
    accent: hexOf(theme.accent, '#ff6f91'),
    ink: hexOf(theme.ink, '#3d1a4d'),
    b0: hexOf(theme.bubbles[0], '#ff6f91'),
    b1: hexOf(theme.bubbles[1], '#ffb02e'),
    b2: hexOf(theme.bubbles[2], '#26b6ad'),
    b3: hexOf(theme.bubbles[3], '#8b6ff0'),
    b4: hexOf(theme.bubbles[4], '#3f93e6'),
  };
  const bigColor = hexOf(thumb.bigColor, pal.accent);
  const smallColor = hexOf(thumb.smallColor, pal.b1);

  // Resplandor cálido inferior para separar a los personajes del fondo
  const glow = ctx.createLinearGradient(0, 0, 0, H);
  glow.addColorStop(0, 'rgba(30, 8, 48, 0.20)');
  glow.addColorStop(0.30, 'rgba(30, 8, 48, 0.02)');
  glow.addColorStop(0.62, 'rgba(255,255,255,0)');
  glow.addColorStop(1, 'rgba(30, 8, 48, 0.26)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Destellos decorativos
  const sp = [
    [70, 300, 26, pal.b1, 0.2], [1215, 250, 22, pal.b0, 0.5], [880, 70, 17, '#ffffff', 0.1],
    [1120, 420, 16, pal.b2, 0.7], [250, 390, 14, '#ffffff', 0.3], [640, 60, 13, pal.b1, 0.4],
  ];
  for (const [sx, sy, sr, col, rot] of sp) drawSparkle(ctx, sx, sy, sr, col, rot);

  // Píldora superior con el "eyebrow"
  const eyebrow = String(thumb.eyebrow || data.eyebrow || 'CANCIÓN INFANTIL ORIGINAL').toUpperCase();
  ctx.font = '700 25px Fredoka, "Baloo 2", sans-serif';
  const ew = ctx.measureText(eyebrow).width;
  const pillW = ew + 58;
  const pillX = 46;
  const pillY = 24;
  const pillH = 46;
  ctx.save();
  ctx.shadowColor = 'rgba(40, 12, 56, 0.35)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  rr(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = 'rgba(255, 252, 246, 0.96)';
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 4;
  ctx.strokeStyle = pal.accent;
  rr(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.stroke();
  ctx.font = '700 25px Fredoka, "Baloo 2", sans-serif';
  ctx.fillStyle = mixHex(pal.accent, '#2a0c3a', 0.35);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(eyebrow, pillX + 29, pillY + pillH / 2 + 1);

  // Línea grande
  const bigText = String(thumb.big || data.title || 'LUMI Y TOTO').toUpperCase();
  const bigSize = fitFont(ctx, bigText, 800, '"Baloo 2", Fredoka, sans-serif', 1130, 150, 78, 4);
  const bigBase = pillY + pillH + bigSize * 0.84 + 10;
  drawSticker(ctx, bigText, 44, bigBase, {
    weight: 800, size: bigSize, fill: bigColor, rot: -0.028, wobble: bigSize * 0.045, seed,
  });

  // Línea pequeña
  const smallText = String(thumb.small || '').toUpperCase();
  let smallBase = bigBase + 78;
  if (smallText) {
    const smallSize = fitFont(ctx, smallText, 700, '"Baloo 2", Fredoka, sans-serif', 1080, 78, 44, 4);
    smallBase = bigBase + smallSize * 0.98 + 8;
    drawSticker(ctx, smallText, 64, smallBase, {
      weight: 700, size: smallSize, fill: smallColor, rot: -0.018, wobble: smallSize * 0.04, seed: seed + 5,
    });
  }

  // Insignia del canal (abajo a la derecha)
  const corner = String(thumb.corner || 'LUMI Y TOTO').toUpperCase();
  ctx.font = '800 44px "Baloo 2", Fredoka, sans-serif';
  const cw = ctx.measureText(corner).width;
  const badgeW = cw + 118;
  const badgeH = 82;
  const bx = W - 40 - badgeW;
  const by = H - 40 - badgeH;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-0.025);
  ctx.shadowColor = 'rgba(40, 12, 56, 0.45)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 9;
  rr(ctx, 0, 0, badgeW, badgeH, badgeH / 2);
  const bgGrad = ctx.createLinearGradient(0, 0, badgeW, 0);
  bgGrad.addColorStop(0, pal.b0);
  bgGrad.addColorStop(0.55, mixHex(pal.b0, pal.b4, 0.55));
  bgGrad.addColorStop(1, pal.b2);
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-0.025);
  rr(ctx, 0, 0, badgeW, badgeH, badgeH / 2);
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  // icono de play
  const ix = 20;
  const iy = (badgeH - 46) / 2;
  rr(ctx, ix, iy, 64, 46, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.fillStyle = '#ff3f62';
  ctx.beginPath();
  ctx.moveTo(ix + 25, iy + 11);
  ctx.lineTo(ix + 25, iy + 35);
  ctx.lineTo(ix + 46, iy + 23);
  ctx.closePath();
  ctx.fill();
  // texto
  ctx.font = '800 44px "Baloo 2", Fredoka, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#3a1750';
  ctx.strokeText(corner, 98, badgeH / 2 + 3);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(corner, 98, badgeH / 2 + 3);
  ctx.restore();

  // Burbujitas de acento
  const bubs = [[1190, 90, 34, mixHex(pal.b2, '#ffffff', 0.4)], [60, 640, 26, mixHex(pal.b1, '#ffffff', 0.3)], [1238, 330, 18, mixHex(pal.b0, '#ffffff', 0.45)], [760, 600, 14, '#ffffff']];
  for (const [ux, uy, ur, col] of bubs) {
    ctx.beginPath();
    ctx.arc(ux, uy, ur, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.82;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ux - ur * 0.32, uy - ur * 0.34, ur * 0.2, 0, Math.PI * 2);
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
