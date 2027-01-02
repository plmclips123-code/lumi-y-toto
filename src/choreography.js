import * as THREE from 'three';
import { visemeFor, VISEME_SHAPES } from './characters/mouth.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const bump = (t, c, dur) => {
  if (t < c || t > c + dur) return 0;
  return Math.sin((Math.PI * (t - c)) / dur);
};
const hit = (t, c, width) => Math.exp(-Math.pow((t - c) / width, 2));
const sumBumps = (t, times, dur, width = 0) => {
  let m = 0;
  for (const c of times) m = Math.max(m, bump(t, c - 0.02, dur));
  return m;
};

function normText(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñü\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function basePerf(extra = {}) {
  return {
    xOffset: 0,
    zOffset: 0,
    rootYaw: 0.05,
    jump: 0,
    bob: 0,
    squash: 0,
    lean: 0,
    leanX: 0,
    bodyTurn: 0,
    headTilt: 0,
    headNod: 0,
    headTurn: 0,
    headBob: 0,
    blink: 0,
    smileEyes: 0,
    look: { x: 0, y: 0 },
    browRaise: 0.12,
    browTilt: 0,
    mouth: { open: 0, smile: 0.95, width: 1, pucker: 0 },
    arms: {
      L: { raise: 0.4, fwd: 0.05, wave: 0, twist: 0 },
      R: { raise: 0.4, fwd: 0.05, wave: 0, twist: 0 },
    },
    showWand: false,
    // Toto-only extras (ignored by Lumi rig)
    wings: 0.35,
    flapT: 0,
    antennaSway: 0,
    antennaNod: 0,
    tailWag: 0,
    tailLift: 0,
    bulbPulse: 0,
    ...extra,
  };
}

/**
 * Devuelve el texto de la palabra que está siendo cantada en el instante t,
 * o null si no hay palabra activa. Se usa para elegir el viseme de la boca.
 */
function activeWordFor(t, lyric) {
  if (!lyric || !lyric.words || !lyric.words.length) return null;
  const words = lyric.words;
  // Palabra que contiene el instante exacto
  for (const w of words) {
    if (t >= w.s - 0.03 && t <= w.e + 0.03) return w.t;
  }
  // Última palabra que ya empezó (para no dejar la boca cerrada entre sílabas rápidas)
  let last = null;
  for (const w of words) {
    if (t >= w.s - 0.04) last = w.t;
    else break;
  }
  return last;
}

/**
 * Construye el estado de la boca (lip-sync) con visemes.
 *   e         : intensidad/envelope del audio (0-1)
 *   pucker    : 0-1, labios hacia adelante (u, o, beso)
 *   closedSmile: sonrisa cuando está cerrada
 *   seed      : semilla para micro-variación determinista
 *   t         : tiempo actual (segundos)
 *   word      : texto de la palabra activa (para viseme)
 *   tone      : tono/intensidad del momento (0-1), escala cuánto se abre la boca
 */
function mouthFor(e, pucker, closedSmile, seed, t, word = null, tone = 1) {
  const toneClamped = clamp(tone, 0, 1);
  const openIntensity = clamp(Math.pow(clamp(e, 0, 1), 0.85) * toneClamped, 0, 1);

  // Si hay pucker fuerte (u, o, beso), usar forma redonda
  if (pucker > 0.25) {
    const v = visemeFor(word || 'u');
    const base = VISEME_SHAPES[v] ?? VISEME_SHAPES.u;
    return {
      open: clamp(base.open * openIntensity + 0.1, 0, 1),
      smile: base.smile,
      width: base.width,
      pucker: clamp(Math.max(pucker, base.pucker), 0, 1),
      viseme: v,
      tone: toneClamped,
    };
  }

  // Boca cerrada (silencio entre palabras o consonantes cerradas)
  if (openIntensity < 0.055) {
    return { open: 0, smile: closedSmile, width: 1, pucker: 0, viseme: 'closed', tone: toneClamped };
  }

  // Hay palabra activa → viseme específico de la letra
  if (word) {
    const v = visemeFor(word);
    const base = VISEME_SHAPES[v] ?? VISEME_SHAPES.open;
    const open = clamp(base.open * openIntensity, 0.05, 1);
    return {
      open,
      smile: base.smile,
      width: base.width,
      pucker: base.pucker,
      viseme: v,
      tone: toneClamped,
    };
  }

  // Sin palabra concreta pero hay audio → boca abierta genérica según intensidad
  const open = clamp(openIntensity * (0.88 + 0.12 * Math.sin(t * 27 + seed)), 0.05, 1);
  return { open, smile: 0.92 - 0.36 * open, width: 1.05 - 0.12 * open, pucker: 0, viseme: 'open', tone: toneClamped };
}

const FROZEN_LUMI = basePerf({
  jump: 0, bob: 0, squash: 0.03, lean: 0.02, bodyTurn: 0.06, headTilt: 0.16, headNod: -0.04, headTurn: -0.08,
  blink: 0, smileEyes: 0.45, browRaise: 0.95, look: { x: 0.2, y: 0.12 },
  arms: { L: { raise: 2.0, fwd: 0.2, wave: 0, twist: 0.1 }, R: { raise: 0.6, fwd: 0.95, wave: 0, twist: 0 } },
  showWand: false, rootYaw: 0.08,
});
const FROZEN_TOTO = basePerf({
  jump: 0.02, squash: 0.05, lean: -0.07, bodyTurn: -0.1, blink: 0, smileEyes: 0.55, browRaise: 0.9, look: { x: -0.15, y: 0.15 },
  arms: { L: { raise: 1.25, fwd: 0.45, wave: 0, twist: 0 }, R: { raise: 1.55, fwd: 0.35, wave: 0, twist: 0 } },
  wings: 0.95, flapT: 4.1, antennaSway: 0.3, antennaNod: -0.12, tailWag: 0.45, tailLift: 0.18, bulbPulse: 0.7, rootYaw: -0.08, xOffset: -0.06,
});

function blendPerf(p, f, k) {
  if (k <= 0.001) return p;
  if (k >= 0.999) return { ...f, arms: { L: { ...f.arms.L }, R: { ...f.arms.R } }, look: { ...f.look }, mouth: { ...f.mouth } };
  const out = { ...p };
  for (const key of ['xOffset', 'zOffset', 'rootYaw', 'jump', 'bob', 'squash', 'lean', 'leanX', 'bodyTurn', 'headTilt', 'headNod', 'headTurn', 'headBob', 'blink', 'smileEyes', 'browRaise', 'browTilt', 'wings', 'antennaSway', 'antennaNod', 'tailWag', 'tailLift', 'bulbPulse']) {
    if (typeof f[key] === 'number') out[key] = lerp(p[key] ?? 0, f[key], k);
  }
  out.look = { x: lerp(p.look.x, f.look.x, k), y: lerp(p.look.y, f.look.y, k) };
  out.mouth = {
    open: lerp(p.mouth.open, f.mouth.open, k),
    smile: lerp(p.mouth.smile, f.mouth.smile, k),
    width: lerp(p.mouth.width, f.mouth.width, k),
    pucker: lerp(p.mouth.pucker, f.mouth.pucker, k),
  };
  out.arms = {
    L: { raise: lerp(p.arms.L.raise, f.arms.L.raise, k), fwd: lerp(p.arms.L.fwd, f.arms.L.fwd, k), wave: lerp(p.arms.L.wave ?? 0, f.arms.L.wave, k), twist: lerp(p.arms.L.twist ?? 0, f.arms.L.twist, k) },
    R: { raise: lerp(p.arms.R.raise, f.arms.R.raise, k), fwd: lerp(p.arms.R.fwd, f.arms.R.fwd, k), wave: lerp(p.arms.R.wave ?? 0, f.arms.R.wave ?? 0, k), twist: lerp(p.arms.R.twist ?? 0, f.arms.R.twist, k) },
  };
  out.showWand = k < 0.5 ? p.showWand : f.showWand;
  out.flapT = p.flapT;
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Catálogo de gestos genéricos (se eligen por sección, texto y semilla)     */
/* -------------------------------------------------------------------------- */
const VERSE_FALLBACK = ['openWide', 'waveInvite', 'pointR', 'pointL', 'swayClap', 'heartHug', 'spinGroove', 'bounce', 'twirl'];
const CHORUS_FALLBACK = ['grooveBig', 'openWide', 'reachSky', 'jumpBeat', 'waveInvite', 'clapGroove', 'spinGroove', 'danceDisco', 'bounce'];
const BRIDGE_FALLBACK = ['openWide', 'grooveBig', 'twirl'];

// Pistas por palabra clave (texto normalizado sin acentos).
const KEYWORD_GESTURES = [
  [/sopla|pompero/, 'wandBlow'],
  [/aplaude|clap|palmas|palmitas/, 'clapGroove'],
  [/salta|saltan|saltar|saltito|brinca|brincan|boing|botan|rebota/, 'jumpBeat'],
  [/vuelan|vuelen|vuela|volar|flotan|flota|alas/, 'openWings'],
  [/gira|giran|rueda|ruedan|baile|bailan|baila|fiesta/, 'spinGroove'],
  [/abrazo|abrazos|amor|corazon|corazones|amigos|amistad|contentos|carino/, 'heartHug'],
  [/sol|cielo|estrella|estrellas|estrellita|luna|lunita|brilla|brillan|rayos|temprano|amanecer|anochecer|estrellado/, 'reachSky'],
  [/suena|suenan|cantan|canta|cantar|melodia|cancion|sonido|ritmo|compas/, 'grooveBig'],
];

/**
 * Coreografía genérica: traduce el tiempo de la canción en estados de Lumi y
 * Toto (lip-sync, baile, gestos, saltos, aplausos, congelación…).
 *
 * No depende de la letra de una canción concreta: usa la sección, el índice de
 * la línea, palabras clave y la semilla del episodio para elegir un gesto.
 */
export class Choreography {
  constructor(meta) {
    this.meta = meta;
    this.events = meta.events ?? {};
    this.lines = meta.lines ?? [];
    this.songLines = this.lines.filter((l) => l.kind === 'song');
    this.sections = meta.sections ?? [];
    this.seed = Number(meta.seed ?? 1) || 1;

    this.sp = {};
    for (const l of this.lines.filter((x) => x.kind === 'speech')) this.sp[l.id] = l;

    this.bySection = {};
    for (const l of this.songLines) (this.bySection[l.section] ||= []).push(l);
    for (const k of Object.keys(this.bySection)) this.bySection[k].sort((a, b) => a.start - b.start);

    this.outroLines = this.bySection.outro ?? [];
    this.outroSongEnd = this.outroLines.length ? this.outroLines[this.outroLines.length - 1].end : 0;

    this.gestures = new Map();
    this._assignGestures();
  }

  /* ----------------------- elección de gestos por línea ----------------------- */
  _assignGestures() {
    const pickHint = (text) => {
      for (const [re, id] of KEYWORD_GESTURES) if (re.test(text)) return id;
      return null;
    };
    const chooseFallback = (list, key) => {
      const h = hashStr(`${this.seed}|${key}`);
      return list[h % list.length];
    };
    const build = (line, id, idxInSection) => {
      const words = line.words ?? [];
      const n = words.length;
      let hits = [];
      if (id === 'jumpBeat') {
        const re = /salta|saltan|saltar|saltito|brinca|brincan|boing|botan|rebota|hop/;
        hits = words.filter((w) => re.test(normText(w.t))).map((w) => w.s);
        if (hits.length < 2) {
          hits = [words[0]?.s, words[Math.max(0, Math.floor(n / 2))]?.s, words[n - 1]?.s].filter((x) => Number.isFinite(x));
        }
        if (hits.length > 4) hits = [hits[0], hits[1], hits[hits.length - 2], hits[hits.length - 1]];
      } else if (id === 'clapGroove') {
        const re = /aplaude|clap|palmas|palmitas|clac/;
        hits = words.filter((w) => re.test(normText(w.t))).map((w) => w.s);
        if (!hits.length) {
          hits = [words[0]?.s, words[Math.max(0, Math.floor(n / 2))]?.s, words[n - 1]?.s].filter((x) => Number.isFinite(x));
        }
      }
      const variant = hashStr(`${this.seed}|${line.id}|${idxInSection}`);
      const side = variant % 2 ? 1 : -1;
      return { id, variant, side, hits };
    };

    for (const sid of Object.keys(this.bySection)) {
      const list = this.bySection[sid];
      let prevId = null;
      list.forEach((line, idx) => {
        const text = normText(line.text);
        let id = null;
        if (sid === 'outro') {
          if (idx === 0) id = 'waveBye';
          else if (idx === list.length - 1) id = 'blowKiss';
          else if (idx === 2) id = 'heartHug';
          else id = pickHint(text) ?? 'openWide';
        } else if (sid === 'bridge') {
          id = idx < 4 ? null : (pickHint(text) ?? chooseFallback(BRIDGE_FALLBACK, `${sid}|${idx}|${line.text}`));
        } else {
          const hint = pickHint(text);
          const isChorus = sid.startsWith('chorus');
          const pool = isChorus ? CHORUS_FALLBACK : VERSE_FALLBACK;
          if (hint) id = hint;
          else {
            id = chooseFallback(pool, `${sid}|${idx}|${text}`);
            if (id === prevId) id = chooseFallback(pool, `${sid}|${idx}|${text}|alt`);
          }
          // Un gesto de "soplar" solo tiene sentido con Lumi (ella lleva el pompero).
          if (id === 'wandBlow' && !line.words.some((w) => /sopla|pompero/.test(normText(w.t)))) id = 'openWide';
        }
        if (id) {
          this.gestures.set(line.id, build(line, id, idx));
          prevId = id;
        }
      });
    }
  }

  /* ------------------------------ utilidades ------------------------------ */
  sectionAt(t) {
    let cur = this.sections[0];
    for (const s of this.sections) if (t >= s.start) cur = s;
    return cur;
  }

  envelopeAt(t) {
    const env = this.meta.envelope;
    if (!env || !env.length) return 0;
    const hz = this.meta.envelopeHz ?? 50;
    const x = clamp(t * hz, 0, env.length - 1.001);
    const i = Math.floor(x);
    const f = x - i;
    return env[i] * (1 - f) + env[i + 1] * f;
  }

  blinkAt(t, seed) {
    const period = 3.25 + (seed % 3) * 0.52;
    const local = (t + seed * 0.77) % period;
    if (local < 0.17) return Math.sin((Math.PI * local) / 0.17);
    return 0;
  }

  wordTime(line, wordRe) {
    if (!line) return null;
    const w = line.words.find((x) => wordRe.test(x.t));
    return w ? w.s : null;
  }

  /** Programación de las burbujas grandes de color (verso 2 y puente). */
  colorSchedule() {
    const v2 = this.events.verse2Colors ?? [];
    const br = this.events.bridgeColors ?? [];
    const v2pos = [[-1.95, 2.55], [1.95, 2.6], [1.15, 3.3], [-1.8, 2.65], [1.85, 2.7], [0.25, 3.35]];
    const brpos = [[-1.95, 2.6], [1.9, 2.7], [-1.25, 3.3], [1.4, 3.25]];
    const out = [];
    v2.forEach((c, i) => {
      const t0 = c.t + 0.02;
      const next = v2[i + 1];
      const t1 = next ? next.t - 0.05 : Math.min(t0 + 3.2, t0 + 5.5);
      out.push({ t0, t1, hex: c.hex, name: c.name ?? `v2-${i}`, pos: v2pos[i % v2pos.length], idx: i, group: 'v2' });
    });
    br.forEach((c, i) => {
      const t0 = c.t + 0.02;
      const next = br[i + 1];
      const t1 = next ? next.t - 0.05 : Math.min(t0 + 3.1, t0 + 5.0);
      out.push({ t0, t1, hex: c.hex, name: c.name ?? `br-${i}`, pos: brpos[i % brpos.length], idx: i, group: 'br' });
    });
    return out;
  }

  _bridgeWin(t, k, padStart = 0.05, padEnd = 0.3) {
    const arr = this.bySection.bridge;
    if (!arr || !arr[k]) return false;
    const ln = arr[k];
    const next = arr[k + 1];
    const end = next ? Math.min(ln.end + padEnd, next.start - 0.02) : ln.end + padEnd;
    return t >= ln.start - padStart && t <= end;
  }

  /* --------------------------- gestos (Lumi + Toto) --------------------------- */
  _applyGesture(g, p, q, c) {
    const { t, sway, up, dn, hop, env } = c;
    const variant = g.variant;
    const side = g.side;
    const hitNow = g.hits.length ? sumBumps(t, g.hits, 0.42) : 0;
    const clapNow = g.hits.length ? sumBumps(t, g.hits, 0.32) : 0.4 * hop;

    switch (g.id) {
      case 'reachSky': {
        const w = 0.12 * Math.sin(t * 6.3 + (variant % 7) * 0.2);
        p.arms.R = { raise: 2.15 + w, fwd: 0.18, wave: 0.28, twist: 0 };
        p.arms.L = { raise: 2.15 - w, fwd: 0.18, wave: 0.28, twist: 0 };
        p.look = { x: 0.1 * sway, y: 0.75 };
        p.headNod = -0.1;
        p.smileEyes = 0.7;
        p.browRaise = 0.6;
        p.jump += 0.1 + 0.08 * hop;
        p.squash -= 0.06;
        q.arms.R = { raise: 2.0 + w, fwd: 0.2, wave: 0.3, twist: 0 };
        q.arms.L = { raise: 2.0 - w, fwd: 0.2, wave: 0.3, twist: 0 };
        q.look = { x: 0.1 * sway, y: 0.85 };
        q.headTilt = 0.06 * Math.sin(t * 3);
        q.jump += 0.14 + 0.1 * hop;
        q.wings = 0.95;
        q.smileEyes = 0.75;
        q.browRaise = 0.6;
        q.bulbPulse += 0.5;
        break;
      }
      case 'openWide': {
        const flut = 0.12 * Math.sin(t * 5.2 + variant);
        p.arms.R = { raise: 1.5 + flut, fwd: 0.12, wave: 0.55, twist: 0 };
        p.arms.L = { raise: 1.5 - flut, fwd: 0.12, wave: 0.55, twist: 0 };
        p.look = { x: 0.25 * Math.sin(t * 0.8 + variant), y: 0.55 };
        p.headNod = -0.05;
        p.browRaise = 0.65;
        p.smileEyes = 0.55;
        p.lean = 0.05 * sway;
        p.jump += 0.06 * hop;
        q.arms.R = { raise: 1.5 + flut, fwd: 0.2, wave: 0.6, twist: 0 };
        q.arms.L = { raise: 1.5 - flut, fwd: 0.2, wave: 0.6, twist: 0 };
        q.look = { x: 0.2 * Math.sin(t * 0.7 + 1), y: 0.6 };
        q.wings = 0.85 + 0.15 * hop;
        q.smileEyes = 0.65;
        q.browRaise = 0.55;
        q.jump += 0.1 * hop;
        break;
      }
      case 'waveInvite': {
        const arm = side > 0 ? 'R' : 'L';
        const other = side > 0 ? 'L' : 'R';
        const wave = 1.15 + 0.22 * Math.sin(t * 8.5 + variant);
        p.arms[arm] = { raise: 1.95, fwd: 0.22, wave, twist: 0.1 * side };
        p.arms[other] = { raise: 0.85, fwd: 0.25, wave: 0.3, twist: 0 };
        p.headTilt = 0.09 * side;
        p.look = { x: 0.3 * side, y: 0.25 };
        p.smileEyes = 0.6;
        p.browRaise = 0.6;
        p.jump += 0.07 * hop;
        p.lean = 0.04 * side;
        q.arms[arm] = { raise: 1.85, fwd: 0.25, wave: wave * 0.95, twist: 0 };
        q.arms[other] = { raise: 0.9, fwd: 0.25, wave: 0.35, twist: 0 };
        q.headTurn = 0.16 * side;
        q.look = { x: 0.4 * side, y: 0.25 };
        q.wings = 0.8;
        q.smileEyes = 0.65;
        q.browRaise = 0.5;
        q.jump += 0.1 * hop;
        q.tailWag += 0.25 * sway;
        break;
      }
      case 'jumpBeat': {
        const j = hitNow;
        p.jump += 0.3 * j + 0.06 * hop;
        p.squash += 0.08 * j;
        p.arms.R = { raise: 1.9 + 0.35 * j, fwd: 0.18, wave: 0.55, twist: 0 };
        p.arms.L = { raise: 1.9 + 0.35 * j, fwd: 0.18, wave: 0.55, twist: 0 };
        p.look = { x: 0.1 * sway, y: 0.45 };
        p.headNod = -0.06;
        p.smileEyes = 0.65 + 0.15 * j;
        p.browRaise = 0.6;
        q.jump += 0.42 * j + 0.1 * hop;
        q.wings = 0.85 + 0.25 * j;
        q.arms.R = { raise: 1.85 + 0.3 * j, fwd: 0.2, wave: 0.6, twist: 0 };
        q.arms.L = { raise: 1.85 + 0.3 * j, fwd: 0.2, wave: 0.6, twist: 0 };
        q.tailLift = 0.3;
        q.smileEyes = 0.75;
        q.browRaise = 0.55;
        q.bulbPulse += 0.5 * j;
        break;
      }
      case 'wandBlow': {
        p.showWand = true;
        const s = this.wordTime(c.line, /sopla|pompero/) ?? (c.line ? c.line.start + 0.3 : t);
        p.arms.R = { raise: 1.18, fwd: 0.32, wave: 0.06, twist: 0.3 };
        p.arms.L = { raise: 0.5, fwd: 0.25, wave: 0.15, twist: 0 };
        p.leanX = 0.055;
        p.headNod = 0.05;
        p.headTilt = 0.05;
        p.headTurn = -0.1;
        p.look = { x: -0.62, y: 0.22 };
        p.browRaise = 0.5;
        p.smileEyes = 0.45;
        p.jump = 0.02 * hop;
        if (t >= s - 0.15) p._pucker = 0.45 + 0.5 * Math.min(1, env * 1.5 + 0.25);
        q.headTurn = -0.32;
        q.headTilt = -0.1;
        q.look = { x: -0.95, y: 0.15 };
        q.lean = -0.06;
        q.arms.L = { raise: 0.7, fwd: 0.6, wave: 0.15, twist: 0 };
        q.arms.R = { raise: 0.8, fwd: 0.45, wave: 0.3, twist: 0 };
        q.wings = 0.6 + 0.25 * Math.sin(t * 9);
        q.jump += 0.05 + 0.03 * Math.sin(t * 5.5);
        q.smileEyes = 0.55;
        q.browRaise = 0.55;
        q.tailWag += 0.3 * Math.sin(t * 5);
        q.bulbPulse += 0.2 + 0.2 * Math.sin(t * 6);
        break;
      }
      case 'heartHug': {
        const pulseH = 0.5 + 0.5 * Math.sin(t * 5.0 + (variant % 5));
        p.arms.L = { raise: 1.05 + 0.08 * pulseH, fwd: 0.82, wave: 0.05, twist: -0.5 };
        p.arms.R = { raise: 1.05 + 0.08 * pulseH, fwd: 0.82, wave: 0.05, twist: 0.5 };
        p.headTilt = 0.12;
        p.look = { x: 0.05, y: 0.1 };
        p.smileEyes = 0.7;
        p.browRaise = 0.5;
        p.lean = 0.03 * sway;
        q.arms.L = { raise: 1.0 + 0.08 * pulseH, fwd: 0.72, wave: 0.05, twist: -0.45 };
        q.arms.R = { raise: 1.0 + 0.08 * pulseH, fwd: 0.72, wave: 0.05, twist: 0.45 };
        q.headTilt = 0.1;
        q.look = { x: 0.0, y: 0.1 };
        q.wings = 0.75;
        q.smileEyes = 0.75;
        q.bulbPulse += 0.35;
        break;
      }
      case 'spinGroove': {
        const sgn = variant % 2 ? 1 : -1;
        p.bodyTurn = 0.26 * sway * sgn;
        p.arms.R = { raise: 1.55 + 0.45 * Math.max(0, sway * sgn), fwd: 0.2, wave: 0.6, twist: 0 };
        p.arms.L = { raise: 1.55 + 0.45 * Math.max(0, -sway * sgn), fwd: 0.2, wave: 0.6, twist: 0 };
        p.headTilt = -0.12 * sway * sgn;
        p.look = { x: 0.3 * sway * sgn, y: 0.2 };
        p.smileEyes = 0.55 + 0.2 * hop;
        p.lean = 0.08 * sway * sgn;
        q.bodyTurn = 0.28 * sway * sgn;
        q.arms.R = { raise: 1.6 + 0.4 * Math.max(0, sway * sgn), fwd: 0.22, wave: 0.65, twist: 0 };
        q.arms.L = { raise: 1.6 + 0.4 * Math.max(0, -sway * sgn), fwd: 0.22, wave: 0.65, twist: 0 };
        q.headTilt = 0.09 * sway * sgn;
        q.wings = 0.7 + 0.3 * hop;
        q.jump += 0.12 * hop;
        q.smileEyes = 0.65;
        q.bulbPulse += 0.3 * hop;
        break;
      }
      case 'pointR':
      case 'pointL': {
        const s = g.id === 'pointR' ? 1 : -1;
        const arm = s > 0 ? 'R' : 'L';
        const other = s > 0 ? 'L' : 'R';
        const jig = 0.1 * Math.sin(t * 6.4 + variant);
        p.arms[arm] = { raise: 2.2 + jig, fwd: 0.12, wave: 0.15, twist: 0 };
        p.arms[other] = { raise: 0.62, fwd: 0.2, wave: 0.25, twist: 0 };
        p.look = { x: 0.6 * s, y: 0.75 };
        p.headTurn = 0.16 * s;
        p.headTilt = -0.1 * s;
        p.browRaise = 0.6;
        p.smileEyes = 0.55;
        p.bodyTurn = 0.1 * s;
        p.jump += 0.05 * hop;
        q.arms[arm] = { raise: 2.0 + jig, fwd: 0.18, wave: 0.2, twist: 0 };
        q.arms[other] = { raise: 0.8, fwd: 0.25, wave: 0.4, twist: 0 };
        q.look = { x: 0.65 * s, y: 0.8 };
        q.headTurn = 0.16 * s;
        q.headTilt = 0.06 * s;
        q.wings = 0.8;
        q.jump += 0.1 * hop;
        q.smileEyes = 0.65;
        q.browRaise = 0.55;
        q.bulbPulse += 0.3;
        break;
      }
      case 'swayClap':
      case 'clapGroove': {
        // swayClap: palmada suave al compás; clapGroove: palmadas marcadas en las palabras.
        const cNow = g.id === 'clapGroove' ? clapNow : 0.35 + 0.45 * hop;
        p.arms.L = { raise: 1.05 + 0.32 * cNow, fwd: 0.8 + 0.42 * cNow, wave: 0, twist: -0.5 + 0.45 * cNow };
        p.arms.R = { raise: 1.05 + 0.32 * cNow, fwd: 0.8 + 0.42 * cNow, wave: 0, twist: 0.5 - 0.45 * cNow };
        p.squash += 0.14 * cNow;
        p.jump += 0.06 * cNow;
        p.headNod = 0.035 * cNow;
        p.browRaise = 0.5 + 0.3 * cNow;
        p.smileEyes = 0.45 + 0.35 * cNow;
        p.look = { x: 0, y: 0.1 };
        q.arms.L = { raise: 1.15 + 0.32 * cNow, fwd: 0.68 + 0.4 * cNow, wave: 0, twist: -0.45 + 0.4 * cNow };
        q.arms.R = { raise: 1.15 + 0.32 * cNow, fwd: 0.68 + 0.4 * cNow, wave: 0, twist: 0.45 - 0.4 * cNow };
        q.jump += 0.12 * cNow;
        q.squash += 0.16 * cNow;
        q.wings = 0.7 + 0.25 * cNow;
        q.bulbPulse += 0.5 * cNow;
        q.smileEyes = 0.5 + 0.35 * cNow;
        break;
      }
      case 'grooveBig': {
        p.arms.R.raise += 0.35 * Math.pow(hop, 1.2) + 0.1;
        p.arms.L.raise += 0.35 * Math.pow(hop, 1.2) + 0.1;
        p.arms.R.fwd = 0.3;
        p.arms.L.fwd = 0.3;
        p.smileEyes = 0.45 + 0.3 * hop;
        p.jump += 0.1 * hop;
        q.arms.R.raise += 0.3 * Math.pow(hop, 1.2);
        q.arms.L.raise += 0.3 * Math.pow(hop, 1.2);
        q.wings = 0.5 + 0.45 * hop;
        q.smileEyes = 0.45 + 0.3 * hop;
        q.bulbPulse += 0.25 * hop;
        break;
      }
      case 'openWings': {
        const fl = 0.25 * Math.sin(t * 6.5);
        p.arms.R = { raise: 1.8 + fl + 0.2 * up, fwd: 0.15, wave: 0.85, twist: 0 };
        p.arms.L = { raise: 1.8 - fl + 0.2 * dn, fwd: 0.15, wave: 0.85, twist: 0 };
        p.look = { x: 0.2 * sway, y: 0.55 };
        p.smileEyes = 0.62;
        p.jump += 0.05 * hop;
        q.arms.R = { raise: 1.72 + fl + 0.2 * up, fwd: 0.2, wave: 0.85, twist: 0 };
        q.arms.L = { raise: 1.72 - fl + 0.2 * dn, fwd: 0.2, wave: 0.85, twist: 0 };
        q.wings = 0.95;
        q.look = { x: 0.1 * sway, y: 0.6 };
        q.jump += 0.16 * hop;
        q.smileEyes = 0.65;
        q.bulbPulse += 0.3 * hop;
        break;
      }
      case 'waveBye': {
        const w = 1.3 + 0.22 * Math.sin(t * 8.2);
        p.arms.R = { raise: 1.92 + 0.06 * Math.sin(t * 4.6), fwd: 0.2, wave: w, twist: 0.1 };
        p.arms.L = { raise: 0.72 + 0.1 * Math.sin(t * 3.2), fwd: 0.2, wave: 0.5, twist: 0 };
        p.smileEyes = 0.65;
        p.browRaise = 0.5;
        p.headTilt = 0.08 - 0.06 * sway;
        p.jump += 0.05 * hop;
        q.arms.R = { raise: 1.85 + 0.06 * Math.sin(t * 4.6), fwd: 0.22, wave: 1.2, twist: 0 };
        q.arms.L = { raise: 0.9, fwd: 0.22, wave: 0.55, twist: 0 };
        q.smileEyes = 0.7;
        q.wings = 0.65 + 0.15 * hop;
        q.jump += 0.06 * hop;
        q.tailWag += 0.25 * sway;
        break;
      }
      case 'blowKiss': {
        p.arms.R = { raise: 1.35, fwd: 1.12, wave: 0.12, twist: 0.35 };
        p.arms.L = { raise: 0.75, fwd: 0.15, wave: 0.4, twist: 0 };
        p.leanX = 0.05;
        p.headTilt = 0.1;
        p.smileEyes = 0.68;
        p.browRaise = 0.5;
        p.jump += 0.05 * hop;
        p._pucker = 0.5 + 0.35 * Math.sin(t * 7) ** 2;
        q.arms.R = { raise: 1.85, fwd: 0.22, wave: 1.1, twist: 0 };
        q.arms.L = { raise: 0.95, fwd: 0.25, wave: 0.6, twist: 0 };
        q.wings = 0.65 + 0.25 * hop;
        q.smileEyes = 0.72;
        q.jump += 0.07 * hop;
        q.tailWag += 0.3 * sway;
        break;
      }
      case 'danceDisco': {
        // Manos arriba, movimiento de cadera y hombros al ritmo
        const disco = 0.5 * Math.sin(t * 9 + variant);
        p.arms.R = { raise: 2.1 + disco, fwd: 0.2, wave: 0.9, twist: 0.3 * Math.sin(t * 5) };
        p.arms.L = { raise: 2.1 - disco, fwd: 0.2, wave: 0.9, twist: -0.3 * Math.sin(t * 5) };
        p.lean = 0.12 * Math.sin(t * 4);
        p.bodyTurn = 0.15 * Math.sin(t * 4 + 1);
        p.headTilt = 0.08 * Math.sin(t * 3);
        p.smileEyes = 0.6 + 0.2 * hop;
        p.jump += 0.1 * hop;
        q.arms.R = { raise: 2.0 + disco, fwd: 0.25, wave: 0.85, twist: 0.25 * Math.sin(t * 5) };
        q.arms.L = { raise: 2.0 - disco, fwd: 0.25, wave: 0.85, twist: -0.25 * Math.sin(t * 5) };
        q.lean = 0.1 * Math.sin(t * 4);
        q.wings = 0.8 + 0.2 * hop;
        q.smileEyes = 0.65 + 0.2 * hop;
        q.jump += 0.12 * hop;
        q.bulbPulse += 0.3 * hop;
        break;
      }
      case 'bounce': {
        // Saltar como conejo con mucha energía
        const b = 0.5 * Math.abs(Math.sin(t * 11 + variant));
        p.jump += 0.35 * b + 0.15 * hop;
        p.squash += 0.12 * b;
        p.arms.R = { raise: 1.9 + 0.3 * b, fwd: 0.15, wave: 0.6, twist: 0 };
        p.arms.L = { raise: 1.9 + 0.3 * b, fwd: 0.15, wave: 0.6, twist: 0 };
        p.look = { x: 0.1 * sway, y: 0.5 };
        p.headNod = -0.05 * b;
        p.smileEyes = 0.65 + 0.2 * b;
        p.browRaise = 0.6;
        q.jump += 0.45 * b + 0.2 * hop;
        q.squash += 0.15 * b;
        q.arms.R = { raise: 1.85 + 0.3 * b, fwd: 0.2, wave: 0.65, twist: 0 };
        q.arms.L = { raise: 1.85 + 0.3 * b, fwd: 0.2, wave: 0.65, twist: 0 };
        q.tailLift = 0.3 * b;
        q.wings = 0.8 + 0.25 * b;
        q.smileEyes = 0.7 + 0.15 * b;
        q.bulbPulse += 0.4 * b;
        break;
      }
      case 'twirl': {
        // Girar sobre sí mismo con brazos extendidos
        const spin = 0.5 * Math.sin(t * 7 + variant);
        p.bodyTurn = 0.5 * spin;
        p.arms.R = { raise: 1.7 + 0.3 * spin, fwd: 0.1, wave: 0.7, twist: spin };
        p.arms.L = { raise: 1.7 - 0.3 * spin, fwd: 0.1, wave: 0.7, twist: -spin };
        p.headTilt = 0.1 * spin;
        p.look = { x: 0.3 * spin, y: 0.4 };
        p.smileEyes = 0.6;
        p.jump += 0.08 * hop;
        q.bodyTurn = 0.55 * spin;
        q.arms.R = { raise: 1.65 + 0.3 * spin, fwd: 0.15, wave: 0.75, twist: spin };
        q.arms.L = { raise: 1.65 - 0.3 * spin, fwd: 0.15, wave: 0.75, twist: -spin };
        q.headTilt = 0.08 * spin;
        q.wings = 0.75 + 0.2 * Math.abs(spin);
        q.smileEyes = 0.65;
        q.jump += 0.1 * hop;
        break;
      }
      case 'waddle': {
        // Caminar balanceándose como pato
        const w = 0.4 * Math.sin(t * 5 + variant);
        p.lean = 0.15 * w;
        p.bodyTurn = 0.1 * w;
        p.arms.R = { raise: 1.2 + 0.2 * w, fwd: 0.3, wave: 0.4, twist: 0.2 * w };
        p.arms.L = { raise: 1.2 - 0.2 * w, fwd: 0.3, wave: 0.4, twist: -0.2 * w };
        p.headTilt = 0.05 * w;
        p.jump += 0.05 * hop;
        p.smileEyes = 0.55;
        q.lean = 0.12 * w;
        q.bodyTurn = 0.08 * w;
        q.arms.R = { raise: 1.1 + 0.2 * w, fwd: 0.35, wave: 0.45, twist: 0.15 * w };
        q.arms.L = { raise: 1.1 - 0.2 * w, fwd: 0.35, wave: 0.45, twist: -0.15 * w };
        q.tailWag += 0.2 * w;
        q.wings = 0.65 + 0.15 * Math.abs(w);
        q.smileEyes = 0.6;
        q.jump += 0.06 * hop;
        break;
      }
      default: {
        // presentación / balanceo abierto
        p.arms.R = { raise: 1.5 + 0.3 * up, fwd: 0.15, wave: 0.7, twist: 0 };
        p.arms.L = { raise: 1.5 + 0.3 * dn, fwd: 0.15, wave: 0.7, twist: 0 };
        p.look = { x: 0.15 * sway, y: 0.35 };
        p.smileEyes = 0.6;
        p.browRaise = 0.55;
        p.jump += 0.06 * hop;
        q.arms.R = { raise: 1.55 + 0.3 * up, fwd: 0.2, wave: 0.7, twist: 0 };
        q.arms.L = { raise: 1.55 + 0.3 * dn, fwd: 0.2, wave: 0.7, twist: 0 };
        q.wings = 0.7 + 0.2 * hop;
        q.smileEyes = 0.62;
        q.jump += 0.08 * hop;
        q.bulbPulse += 0.25 * hop;
      }
    }
  }

  /* --------------------------- estado completo --------------------------- */
  states(t) {
    const meta = this.meta;
    const ev = this.events;
    const beatPos = (t - (meta.beatOffset ?? 0)) / (meta.beatPeriod || 0.5085);
    const bf = beatPos - Math.floor(beatPos);
    const pulse = Math.exp(-bf * 5.2);
    const sway = Math.sin(Math.PI * beatPos);
    const hop = Math.pow(Math.max(0, Math.sin(Math.PI * bf)), 1.25);
    const land = Math.exp(-bf * 6.5);
    const sec = this.sectionAt(t);
    const sid = sec.id;
    const env = this.envelopeAt(t);
    const duration = meta.duration ?? 0;

    // Línea activa (cantada o hablada) para el lip-sync
    let lyric = null;
    for (const l of this.lines) {
      const words = l.words ?? [];
      const we = words.length ? words[words.length - 1].e : l.end;
      if (t >= l.start - 0.04 && t <= we + 0.07) {
        lyric = l;
        break;
      }
    }
    let lumiE = 0;
    let totoE = 0;
    if (lyric) {
      if (lyric.kind === 'song') {
        lumiE = env;
        totoE = env * 0.86;
      } else if (lyric.who === 'lumi') lumiE = env;
      else totoE = env;
    }
    const speakingLumi = !!lyric && lyric.kind === 'speech' && lyric.who === 'lumi';
    const speakingToto = !!lyric && lyric.kind === 'speech' && lyric.who === 'toto';

    const bridgeLines = this.bySection.bridge ?? [];
    const claps = ev.claps ?? [];
    const clapPulse = clamp(claps.reduce((a, c) => a + hit(t, c, 0.1), 0), 0, 1);
    const bells = ev.countBells ?? [];
    let bellPulse = 0;
    for (const b of bells) bellPulse = Math.max(bellPulse, bump(t, b - 0.02, 0.42));
    const countJump = bells.reduce((a, b) => Math.max(a, bump(t, b - 0.02, 0.4)), 0);

    const colors = this.colorSchedule();
    const v2Colors = colors.filter((c) => c.group === 'v2');
    const brColors = colors.filter((c) => c.group === 'br');
    const activeV2 = v2Colors.find((c) => t >= c.t0 - 0.15 && t <= c.t1) ?? null;
    const activeBr = brColors.find((c) => t >= c.t0 - 0.12 && t <= c.t1) ?? null;
    const bridgeColorPhase = sid === 'bridge' && activeBr && bridgeLines.length >= 5 && t >= bridgeLines[4].start - 0.12;

    // Congelación
    const bridgeSec = this.sections.find((s) => s.id === 'bridge');
    const fz = ev.freeze ?? (bridgeSec
      ? { start: lerp(bridgeSec.start, bridgeSec.end, 0.2), hit: lerp(bridgeSec.start, bridgeSec.end, 0.5), end: lerp(bridgeSec.start, bridgeSec.end, 0.6) }
      : { start: duration * 0.55, hit: duration * 0.58, end: duration * 0.6 });
    const fzIn = smooth(fz.start, fz.start + 0.85, t);
    const fzOut = 1 - smooth(fz.end, fz.end + 0.3, t);
    const freeze = fzIn * fzOut;
    const thawT = t - fz.end;
    const thaw = thawT > 0 && thawT < 0.5 ? Math.sin((Math.PI * thawT) / 0.5) : 0;

    const isChorus = sid === 'chorus1' || sid === 'chorus2' || sid === 'chorus3';
    const amp = sid === 'chorus3' ? 1.15 : isChorus ? 0.98 : sid === 'verse1' || sid === 'verse2' ? 0.6 : sid === 'bridge' ? 0.62 : sid === 'outro' ? 0.46 : 0.4;
    const hopAmp = sid === 'chorus3' ? 0.3 : sid === 'chorus2' ? 0.27 : sid === 'chorus1' ? 0.24 : sid === 'bridge' ? 0.08 : sid === 'verse2' ? 0.11 : sid === 'verse1' ? 0.07 : sid === 'outro' ? 0.08 : 0.06;
    const introLen = Math.max(0.1, sec.end - sec.start);

    // -------------------- Micro-eventos cada 8-12s (impacto en retención) --------------------
    const microCycle = 10; // segundos entre micro-eventos
    const microPhase = (t % microCycle) / microCycle; // 0 a 1
    const microPulse = microPhase < 0.15 ? Math.sin((microPhase / 0.15) * Math.PI) : 0; // pico corto al inicio del ciclo
    const microJump = microPulse * 0.25;
    const microArms = microPulse * 1.5;
    const microSurprise = microPulse * 0.5; // ojos más abiertos, sonrisa más amplia

    /* ================================ LUMI ================================ */
    const p = basePerf();
    p.rootYaw = 0.05;
    p.blink = this.blinkAt(t, 1);
    p.jump = hopAmp * hop;
    p.bob = 0.012 * amp * Math.sin(Math.PI * beatPos * 2);
    p.squash = clamp(0.55 * hopAmp * (land - 0.55 * hop * 0.5), -0.35, 0.45);
    p.lean = 0.075 * amp * sway;
    p.leanX = 0.02 * amp * hop;
    p.bodyTurn = 0.12 * amp * sway;
    p.headTilt = -0.13 * amp * sway + 0.035 * Math.sin(t * 0.9);
    p.headBob = 0.03 * amp * Math.sin(Math.PI * beatPos * 2 - 0.4);
    p.look = { x: 0.05 * sway, y: 0 };
    const up = Math.max(0, sway);
    const dn = Math.max(0, -sway);
    p.arms.R = { raise: 0.36 + 0.12 * amp + 0.6 * amp * up, fwd: 0.22 * amp, wave: 0.3 * amp, twist: 0 };
    p.arms.L = { raise: 0.36 + 0.12 * amp + 0.6 * amp * dn, fwd: 0.22 * amp, wave: 0.3 * amp, twist: 0 };
    let lumiPucker = 0;
    let lumiSmileEyes = 0.15 * amp + 0.15 * hop;
    let lumiBrow = 0.15 + 0.35 * lumiE * (lumiE > 0 ? 0.6 : 0) + 0.1 * hop;

    // Aplicar micro-evento a Lumi
    p.jump += microJump;
    p.smileEyes = clamp(p.smileEyes ?? lumiSmileEyes + microSurprise, 0, 1);
    p.browRaise = clamp(p.browRaise ?? lumiBrow + microSurprise * 0.5, 0, 1.2);

    /* ================================ TOTO ================================ */
    const q = basePerf({ rootYaw: -0.08 });
    const tAmp = amp;
    const tHop = hopAmp * 1.22;
    q.blink = this.blinkAt(t, 4);
    q.jump = tHop * hop;
    q.bob = 0.014 * tAmp * Math.sin(Math.PI * beatPos * 2 + 0.6);
    q.squash = clamp(0.58 * tHop * (land - 0.55 * hop * 0.5), -0.36, 0.48);
    q.lean = 0.09 * tAmp * sway;
    q.leanX = 0.025 * tAmp * hop;
    q.bodyTurn = 0.15 * tAmp * sway;
    q.headTilt = -0.1 * tAmp * sway + 0.05 * Math.sin(t * 1.1 + 0.5);
    q.look = { x: 0.05 * sway, y: 0 };
    q.arms.R = { raise: 0.42 + 0.14 * tAmp + 0.7 * tAmp * up, fwd: 0.25 * tAmp, wave: 0.35 * tAmp, twist: 0 };
    q.arms.L = { raise: 0.42 + 0.14 * tAmp + 0.7 * tAmp * dn, fwd: 0.25 * tAmp, wave: 0.35 * tAmp, twist: 0 };
    q.wings = 0.34 + 0.34 * tAmp * hop + 0.2 * tAmp * (0.5 + 0.5 * pulse);
    q.flapT = t;
    q.antennaSway = 0.18 * sway + 0.06 * Math.sin(t * 3.1);
    q.tailWag = 0.3 * tAmp * sway;
    q.tailLift = 0.12 * tAmp * hop;
    q.bulbPulse = 0.3 * bellPulse + 0.2 * clapPulse + 0.25 * tHop * hop;
    let totoPucker = 0;
    let totoSmileEyes = 0.2 * tAmp + 0.2 * hop;
    let totoBrow = 0.2 + 0.35 * totoE;

    // Aplicar micro-evento a Toto
    q.jump += microJump * 1.1;
    q.smileEyes = clamp(q.smileEyes ?? totoSmileEyes + microSurprise, 0, 1);
    q.browRaise = clamp(q.browRaise ?? totoBrow + microSurprise * 0.5, 0, 1.2);
    q.wings = clamp(q.wings ?? 0.34 + 0.34 * tAmp * hop + 0.2 * tAmp * (0.5 + 0.5 * pulse) + microPulse * 0.3, 0, 1.5);

    /* ----------------------------- INTRO ----------------------------- */
    if (sid === 'intro') {
      // Lumi
      p.showWand = t > sec.start + introLen * 0.65 && t < sec.end + 0.1;
      p.smileEyes = 0.35 + 0.25 * Math.sin(t * 0.9) ** 2;
      if (speakingLumi) {
        const a = this.sp.sp1 && t <= this.sp.sp1.end + 0.08 ? this.sp.sp1 : this.sp.sp3;
        const greet = a && a.id === 'sp1';
        if (greet) {
          p.arms.R = { raise: 1.95, fwd: 0.15, wave: 1.35, twist: 0.1 };
          p.arms.L = { raise: 0.55, fwd: 0.2, wave: 0.15, twist: 0 };
          p.headTilt = 0.09;
          p.lean = 0.035;
        } else {
          p.arms.L = { raise: 1.25, fwd: 0.5, wave: 0.25, twist: -0.2 };
          p.arms.R = { raise: 1.25, fwd: 0.5, wave: 0.25, twist: 0.2 };
          p.leanX = 0.07;
          p.headTilt = -0.08;
          p.browRaise = 0.75;
          p.jump += 0.05 * hop;
        }
        p.browRaise = Math.max(p.browRaise, 0.35 + 0.4 * lumiE);
        p.smileEyes = 0.5;
      } else if (speakingToto) {
        p.headTurn = 0.34;
        p.headTilt = 0.12;
        p.look = { x: 0.9, y: 0.05 };
        p.arms.L = { raise: 0.5, fwd: 0.75, wave: 0.1, twist: -0.35 };
        p.arms.R = { raise: 0.5, fwd: 0.75, wave: 0.1, twist: 0.35 };
        p.smileEyes = 0.65;
        p.lean = 0.04;
        if (t > (this.sp.sp4?.end ?? sec.start + introLen * 0.7)) {
          p.arms.R = { raise: 1.5 + 0.3 * up, fwd: 0.2, wave: 0.8, twist: 0 };
        }
      } else if (t > sec.start + introLen * 0.67) {
        p.arms.R = { raise: 1.5, fwd: 0.85, wave: 0.1, twist: 0 };
        p.arms.L = { raise: 0.9 + 0.5 * dn, fwd: 0.2, wave: 0.6, twist: 0 };
        p.headTilt = 0.1 + 0.06 * sway;
        p.smileEyes = 0.55;
        p.browRaise = 0.45;
      }
      // Toto
      if (speakingToto) {
        const isGreet = this.sp.sp2 && t <= this.sp.sp2.end + 0.08;
        if (isGreet) {
          q.arms.R = { raise: 1.85, fwd: 0.25, wave: 1.25, twist: 0 };
          q.arms.L = { raise: 0.9, fwd: 0.2, wave: 0.3, twist: 0 };
          q.jump += 0.16 * Math.max(0, Math.sin((t - (this.sp.sp2?.start ?? 3.5)) * 5.5)) * 0.8 + 0.1;
          q.headTilt = 0.1;
        } else {
          const base = this.sp.sp4?.start ?? sec.start + introLen * 0.52;
          q.jump += 0.3 * Math.max(bump(t, base + 0.05, 0.5), bump(t, base + 0.72, 0.5), bump(t, base + 1.4, 0.6));
          q.arms.R = { raise: 2.0, fwd: 0.2, wave: 0.6, twist: 0 };
          q.arms.L = { raise: 2.0, fwd: 0.2, wave: 0.6, twist: 0 };
          q.look = { x: -0.15, y: 0.15 };
        }
        q.wings = 0.85;
        q.smileEyes = 0.6;
        q.browRaise = 0.4 + 0.35 * totoE;
        q.bulbPulse += 0.4;
        q.tailWag += 0.25 * Math.sin(t * 8);
      } else if (speakingLumi) {
        q.headTurn = -0.28;
        q.look = { x: -0.85, y: 0.1 };
        q.headTilt = -0.08;
        q.arms.L = { raise: 0.75, fwd: 0.55, wave: 0.25, twist: 0 };
        q.arms.R = { raise: 0.75, fwd: 0.55, wave: 0.25, twist: 0 };
        q.wings = 0.55 + 0.2 * Math.sin(t * 6);
        q.smileEyes = 0.6;
        const qStart = this.sp.sp3?.start ?? sec.start + introLen * 0.43;
        if (t > qStart) {
          q.jump += 0.14 * Math.max(bump(t, qStart + 0.45, 0.4), bump(t, qStart + 0.95, 0.4));
          q.bulbPulse += 0.4;
        }
        q.tailWag += 0.22 * Math.sin(t * 6.5);
      } else if (t > sec.start + introLen * 0.67) {
        q.wings = 0.75 + 0.25 * hop;
        q.arms.R = { raise: 1.15 + 0.45 * up, fwd: 0.25, wave: 0.8, twist: 0 };
        q.arms.L = { raise: 1.15 + 0.45 * dn, fwd: 0.25, wave: 0.8, twist: 0 };
        q.smileEyes = 0.6;
        q.bulbPulse += 0.25 * hop;
      }
    }

    /* ----------------------------- PUENTE ----------------------------- */
    if (sid === 'bridge') {
      p.showWand = false;
      const countActive0 = this._bridgeWin(t, 0, 0.1, 0.35);
      const countActive1 = !countActive0 && this._bridgeWin(t, 1, 0.1, 0.45);
      if (countActive0 || countActive1) {
        const activeCount = countActive0 ? 0 : 1;
        const extra = activeCount === 1
          ? Math.max(bump(t, (bells[4] ?? 0) - 0.02, 0.44), bump(t, (bells[5] ?? 0) - 0.02, 0.44))
          : 0;
        const side = activeCount === 0 ? -1 : 1;
        // Lumi
        p.jump += 0.2 * countJump + 0.26 * extra;
        p.arms.R = { raise: 1.85 + 0.3 * bellPulse + 0.1 * side, fwd: 0.22, wave: 0.35, twist: 0 };
        p.arms.L = { raise: 1.85 + 0.3 * bellPulse - 0.1 * side, fwd: 0.22, wave: 0.35, twist: 0 };
        p.look = { x: 0, y: 0.9 };
        p.headNod = -0.06;
        p.headTilt = 0.07 * side;
        p.browRaise = 0.55 + 0.3 * bellPulse;
        p.smileEyes = 0.45 + 0.25 * bellPulse;
        // Toto
        q.jump += 0.28 * countJump + 0.3 * extra;
        q.arms.R = { raise: 1.75 + 0.35 * bellPulse, fwd: 0.25, wave: 0.35, twist: 0 };
        q.arms.L = { raise: 1.75 + 0.35 * bellPulse, fwd: 0.25, wave: 0.35, twist: 0 };
        q.look = { x: 0, y: 0.95 };
        q.wings = 0.65 + 0.35 * bellPulse;
        q.browRaise = 0.55 + 0.3 * bellPulse;
        q.smileEyes = 0.55 + 0.2 * bellPulse;
        q.bulbPulse += 0.6 * bellPulse;
        q.antennaNod = -0.1 * bellPulse;
        q.tailLift = 0.25;
      }
      if (this._bridgeWin(t, 2, 0.05, 0.45)) {
        const c = clapPulse;
        p.arms.L = { raise: 1.05 + 0.35 * c, fwd: 0.82 + 0.42 * c, wave: 0, twist: -0.5 + 0.45 * c };
        p.arms.R = { raise: 1.05 + 0.35 * c, fwd: 0.82 + 0.42 * c, wave: 0, twist: 0.5 - 0.45 * c };
        p.squash += 0.16 * c;
        p.jump += 0.07 * c;
        p.headNod = 0.035 * c;
        p.browRaise = 0.5 + 0.3 * c;
        p.smileEyes = 0.4 + 0.4 * c;
        p.look = { x: 0, y: 0.1 };
        q.arms.L = { raise: 1.15 + 0.35 * c, fwd: 0.7 + 0.4 * c, wave: 0, twist: -0.45 + 0.4 * c };
        q.arms.R = { raise: 1.15 + 0.35 * c, fwd: 0.7 + 0.4 * c, wave: 0, twist: 0.45 - 0.4 * c };
        q.jump += 0.12 * c;
        q.squash += 0.16 * c;
        q.wings = 0.7 + 0.25 * c;
        q.bulbPulse += 0.5 * c;
        q.smileEyes = 0.5 + 0.35 * c;
      }
    }

    /* ------------------- GESTO DE LA LÍNEA CANTADA ------------------- */
    let gesture = null;
    if (lyric && lyric.kind === 'song') {
      gesture = this.gestures.get(lyric.id) ?? null;
      const isFrozenBridgeLine = sid === 'bridge' && bridgeLines.indexOf(lyric) < 4;
      if (gesture && !isFrozenBridgeLine) {
        this._applyGesture(gesture, p, q, { t, sway, up, dn, hop, env, line: lyric });
      }
    }

    /* ------------------- COLORES (VERSO 2 Y PUENTE) ------------------- */
    if (sid === 'verse2' && activeV2) {
      const c = activeV2;
      const dx = c.pos[0] >= 0.3 ? 1 : c.pos[0] <= -0.3 ? -1 : 0;
      const arm = dx >= 0 ? 'R' : 'L';
      const other = arm === 'R' ? 'L' : 'R';
      const pop = bump(t, c.t0, 0.42);
      // Lumi
      p.arms[arm] = { raise: 2.05 + 0.15 * pop, fwd: 0.15, wave: 0.12, twist: 0.2 * dx };
      p.arms[other] = { raise: 0.6, fwd: 0.2, wave: 0.4, twist: 0 };
      p.look = { x: dx * 0.85, y: 0.85 };
      p.headTurn = dx * 0.24;
      p.headTilt = -dx * 0.08;
      p.browRaise = 0.55 + 0.35 * pop;
      p.smileEyes = 0.55;
      p.jump += 0.12 * pop;
      p.bodyTurn = dx * 0.1 + 0.08 * sway;
      p.lean = dx * 0.035 + 0.04 * sway;
      // Toto
      q.arms[arm] = { raise: 1.85 + 0.2 * pop, fwd: 0.2, wave: 0.3, twist: 0.15 * dx };
      q.arms[other] = { raise: 0.85, fwd: 0.25, wave: 0.5, twist: 0 };
      q.look = { x: dx * 0.85, y: 0.8 };
      q.headTurn = dx * 0.22;
      q.headTilt = dx * 0.07;
      q.jump += 0.16 * pop;
      q.wings = 0.6 + 0.3 * pop;
      q.browRaise = 0.55 + 0.3 * pop;
      q.smileEyes = 0.6;
      q.bulbPulse += 0.4 * pop;
    }
    if (bridgeColorPhase) {
      const c = activeBr;
      const dx = c.pos[0] >= 0.3 ? 1 : c.pos[0] <= -0.3 ? -1 : 0;
      const arm = dx >= 0 ? 'R' : 'L';
      const other = arm === 'R' ? 'L' : 'R';
      const pop = bump(t, c.t0, 0.4);
      // Lumi
      p.arms[arm] = { raise: 2.0 + 0.2 * pop, fwd: 0.15, wave: 0.2, twist: 0.15 * dx };
      p.arms[other] = { raise: 0.75, fwd: 0.2, wave: 0.45, twist: 0 };
      p.look = { x: dx * 0.8, y: 0.85 };
      p.headTurn = dx * 0.22;
      p.headTilt = -dx * 0.06;
      p.browRaise = 0.55 + 0.3 * pop;
      p.jump += 0.13 * pop;
      p.smileEyes = 0.55;
      // Toto
      q.arms[arm] = { raise: 1.9 + 0.2 * pop, fwd: 0.2, wave: 0.35, twist: 0.15 * dx };
      q.arms[other] = { raise: 0.85, fwd: 0.25, wave: 0.5, twist: 0 };
      q.look = { x: dx * 0.8, y: 0.85 };
      q.headTurn = dx * 0.22;
      q.headTilt = dx * 0.06;
      q.jump += 0.18 * pop;
      q.wings = 0.65 + 0.3 * pop;
      q.browRaise = 0.55 + 0.3 * pop;
      q.smileEyes = 0.6;
      q.bulbPulse += 0.45 * pop;
    }

    /* ----------------------------- OUTRO ----------------------------- */
    if (sid === 'outro') {
      p.showWand = t > sec.start + introLen * 0.62 && t < sec.start + introLen * 0.9;
      if (speakingLumi && this.sp.sp5) {
        const ph = (t - this.sp.sp5.start) / Math.max(0.2, this.sp.sp5.end - this.sp.sp5.start);
        if (ph < 0.55) {
          p.arms.R = { raise: 2.0 + 0.08 * Math.sin(t * 5), fwd: 0.18, wave: 1.35, twist: 0.1 };
          p.arms.L = { raise: 0.7 + 0.15 * Math.sin(t * 3), fwd: 0.2, wave: 0.5, twist: 0 };
        } else {
          p.arms.R = { raise: 1.35, fwd: 1.12, wave: 0.12, twist: 0.35 };
          p.arms.L = { raise: 0.75, fwd: 0.15, wave: 0.4, twist: 0 };
          p.leanX = 0.05;
          p.headTilt = 0.1;
          lumiPucker = 0.5 + 0.35 * Math.sin(t * 7) ** 2;
        }
        p.smileEyes = 0.65;
        p.browRaise = 0.5;
        p.jump += 0.06 * hop;
        p.headTilt += -0.08 * sway;
      } else if (speakingToto) {
        p.headTurn = 0.32;
        p.headTilt = 0.1;
        p.look = { x: 0.9, y: 0.05 };
        p.arms.L = { raise: 0.6, fwd: 0.7, wave: 0.1, twist: -0.3 };
        p.arms.R = { raise: 0.6, fwd: 0.7, wave: 0.1, twist: 0.3 };
        p.smileEyes = 0.65;
      } else if (t > this.outroSongEnd + 0.15) {
        p.arms.R = { raise: 1.95, fwd: 0.18, wave: 1.25, twist: 0 };
        p.arms.L = { raise: 1.6 + 0.2 * dn, fwd: 0.2, wave: 0.9, twist: 0 };
        p.smileEyes = 0.7;
        p.browRaise = 0.5;
        p.jump += 0.06 * hop;
      }

      if (speakingToto && this.sp.sp6) {
        const words = this.sp.sp6.words ?? [];
        const base = words[0]?.s ?? this.sp.sp6.start;
        const second = words[1]?.s ?? base + 0.6;
        q.jump += 0.26 * Math.max(bump(t, base + 0.05, 0.46), bump(t, second - 0.02, 0.5));
        q.arms.R = { raise: 1.95, fwd: 0.2, wave: 1.3, twist: 0 };
        q.arms.L = { raise: 0.95, fwd: 0.2, wave: 0.5, twist: 0 };
        q.wings = 0.85;
        q.smileEyes = 0.7;
        q.browRaise = 0.45 + 0.3 * totoE;
        q.bulbPulse += 0.5;
        q.tailWag += 0.3 * Math.sin(t * 7);
      } else if (speakingLumi) {
        q.headTurn = -0.3;
        q.headTilt = -0.08;
        q.look = { x: -0.9, y: 0.1 };
        q.arms.L = { raise: 0.85, fwd: 0.55, wave: 0.25, twist: 0 };
        q.arms.R = { raise: 0.85, fwd: 0.55, wave: 0.25, twist: 0 };
        q.wings = 0.55 + 0.15 * Math.sin(t * 5);
        q.smileEyes = 0.65;
        q.jump += 0.04 * hop;
      } else if (t > this.outroSongEnd + 0.15) {
        q.arms.R = { raise: 1.85 + 0.08 * Math.sin(t * 5), fwd: 0.22, wave: 1.1, twist: 0 };
        q.arms.L = { raise: 0.95 + 0.1 * Math.sin(t * 4.4), fwd: 0.25, wave: 0.6, twist: 0 };
        q.wings = 0.6 + 0.25 * hop;
        q.smileEyes = 0.7;
        q.browRaise = 0.45;
        q.jump += 0.07 * hop;
        q.tailWag += 0.3 * sway;
      }
    }

    // Coro final: energía extra + coletazo de deshielo
    if (sid === 'chorus3') p.jump += 0.06 * pulse;
    if (thaw > 0) {
      p.bodyTurn += 0.14 * thaw * Math.sin(thawT * 34);
      p.headTilt += 0.1 * thaw * Math.sin(thawT * 30 + 1);
      p.jump += 0.05 * thaw * Math.abs(Math.sin(thawT * 22));
      q.bodyTurn += 0.16 * thaw * Math.sin(thawT * 34 + 0.5);
      q.tailWag += 0.5 * thaw * Math.sin(thawT * 26);
      q.wings = 0.9 * thaw + 0.3;
      q.jump += 0.05 * thaw * Math.abs(Math.sin(thawT * 22));
    }

    /* ------------------------- bocas, cejas y congelación ------------------------- */
    // Palabra activa para sincronizar el viseme de la boca con la letra cantada
    const activeWord = (lyric && lyric.kind === 'song') ? activeWordFor(t, lyric) : null;
    const mouthTone = clamp(env, 0, 1); // intensidad del audio como tono de apertura

    p.mouth = mouthFor(lumiE, clamp(Math.max(lumiPucker, p._pucker ?? 0), 0, 1), 0.95, 1.3, t, activeWord, mouthTone);
    p.smileEyes = clamp(Math.max(lumiSmileEyes, typeof p.smileEyes === 'number' ? p.smileEyes : 0), 0, 1);
    p.browRaise = clamp(p.browRaise ?? lumiBrow, 0, 1.2);
    if (lyric && lyric.kind === 'song') p.browRaise = clamp(p.browRaise + 0.25 * lumiE, 0, 1.1);

    q.mouth = mouthFor(totoE, clamp(Math.max(totoPucker, q._pucker ?? 0), 0, 1), 1.0, 2.1, t, activeWord, mouthTone);
    q.smileEyes = clamp(Math.max(totoSmileEyes, typeof q.smileEyes === 'number' ? q.smileEyes : 0), 0, 1);
    q.browRaise = clamp(q.browRaise ?? totoBrow, 0, 1.2);
    if (lyric && lyric.kind === 'song') q.browRaise = clamp(q.browRaise + 0.2 * totoE, 0, 1.1);

    const lumi = blendPerf(p, FROZEN_LUMI, freeze);
    const toto = blendPerf(q, FROZEN_TOTO, freeze);
    if (freeze > 0.02) {
      lumi.mouth = mouthFor(lumiE * (1 - freeze), 0.45 * freeze, lerp(p.mouth.smile, 0.4, freeze), 1.3, t, activeWord, mouthTone * (1 - freeze));
      lumi.mouth.open = lerp(p.mouth.open, 0.16, freeze);
      lumi.blink = 0;
      toto.blink = 0;
      toto.mouth = { open: 0.1 * freeze, smile: 0.55 + 0.2 * (1 - freeze), width: 0.85, pucker: 0.4 * freeze, viseme: 'closed', tone: 0 };
    }

    return { lumi, toto, ctx: { sid, sec, beatPos, bf, pulse, sway, hop, land, env, lyric, lumiE, totoE, freeze, bellPulse, clapPulse } };
  }
}
