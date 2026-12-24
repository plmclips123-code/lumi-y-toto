import * as THREE from 'three';
import { Choreography } from './choreography.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutBack = (x, s = 1.70158) => {
  const t = clamp(x, 0, 1) - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
};
const hit = (t, c, width) => Math.exp(-Math.pow((t - c) / width, 2));
const r3 = (v) => Math.round(v * 1000) / 1000;

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plantillas de cámara (pos, look, drift, fov, sway) inspiradas en los planos
 * del proyecto original. Cada sección elige su secuencia y el generador con
 * semilla reparte los tiempos según la duración real de las secciones.
 */
export const CAMERA_PRESETS = {
  introWide: { pos: [0.0, 2.05, 8.7], look: [0, 2.0, 0], drift: [-0.1, -0.05, -0.45], fov: 36, sway: 0.03, tag: 'Intro · plano general con título' },
  twoShot: { pos: [0.2, 1.55, 6.25], look: [0.05, 1.5, 0], drift: [-0.3, 0.0, -0.2], fov: 36, sway: 0.04, tag: 'Presentación de Lumi y Toto' },
  twoShotWide: { pos: [-0.9, 2.1, 7.6], look: [0.1, 1.62, 0], drift: [0.45, -0.1, -0.3], fov: 37, sway: 0.04, tag: 'Plano abierto' },
  verseWide: { pos: [-1.9, 1.15, 7.0], look: [-0.55, 2.05, 0], drift: [0.4, 0.08, -0.25], fov: 38, sway: 0.05, tag: 'Plano lateral amplio' },
  lumiMid: { pos: [-0.25, 1.75, 4.25], look: [-0.68, 1.76, 0], drift: [-0.15, 0.02, 0.15], fov: 34, sway: 0.025, tag: 'Lumi, plano medio' },
  lumiMidAlt: { pos: [0.35, 1.65, 4.25], look: [-0.55, 1.66, 0], drift: [-0.3, 0.0, -0.1], fov: 34, sway: 0.025, tag: 'Lumi, plano medio cercano' },
  totoMid: { pos: [0.72, 1.15, 4.35], look: [0.84, 1.06, 0], drift: [-0.1, 0.06, -0.12], fov: 34, sway: 0.025, tag: 'Toto salta' },
  duoWide: { pos: [0.25, 2.1, 7.15], look: [0, 1.65, 0], drift: [-0.35, -0.08, -0.3], fov: 36, sway: 0.05, tag: 'Baile en plano general' },
  highCrane: { pos: [-1.5, 3.55, 5.5], look: [0.05, 1.35, 0], drift: [0.35, -0.35, -0.2], fov: 38, sway: 0.04, tag: 'Picado y grúa' },
  lowHero: { pos: [0.0, 0.98, 5.5], look: [0, 1.82, 0], drift: [0.1, 0.1, -0.35], fov: 38, sway: 0.04, tag: 'Contrapicado' },
  playWide: { pos: [0.15, 2.05, 7.7], look: [0, 1.45, -0.4], drift: [-0.3, -0.06, -0.35], fov: 37, sway: 0.035, tag: 'Casita de juegos' },
  totoClose: { pos: [0.42, 1.15, 4.4], look: [0.72, 1.05, 0], drift: [-0.12, 0.05, -0.1], fov: 34, sway: 0.025, tag: 'Toto primer plano' },
  sideLeft: { pos: [1.55, 1.32, 5.7], look: [-0.08, 1.45, 0], drift: [-0.35, 0.06, 0.1], fov: 36, sway: 0.04, tag: 'Dúo lateral' },
  playParty: { pos: [-0.25, 2.0, 7.5], look: [0, 1.55, 0], drift: [0.35, -0.05, -0.3], fov: 36, sway: 0.05, tag: 'Fiesta en la casita' },
  duoFront: { pos: [0.0, 1.56, 5.45], look: [0, 1.48, 0], drift: [0.05, 0.02, -0.35], fov: 34, sway: 0.03, tag: 'Dúo frente a cámara' },
  sideLow: { pos: [-2.0, 1.02, 5.8], look: [0.12, 1.55, 0], drift: [0.4, 0.1, -0.1], fov: 37, sway: 0.04, tag: 'Ángulo bajo lateral' },
  skyWide: { pos: [0.0, 2.05, 8.1], look: [0, 1.75, -0.4], drift: [0.15, -0.08, -0.45], fov: 38, sway: 0.04, tag: 'Cielo de nubes' },
  lumiMid2: { pos: [-0.35, 1.62, 4.7], look: [-0.68, 1.62, 0], drift: [-0.12, 0.03, 0.12], fov: 34, sway: 0.022, tag: 'Lumi cuenta contigo' },
  duoWide2: { pos: [0.2, 1.62, 6.1], look: [0, 1.52, 0], drift: [-0.25, -0.03, -0.25], fov: 35, sway: 0.03, tag: '¡Aplaude con nosotros!' },
  highPush: { pos: [0.0, 2.25, 6.75], look: [0, 1.55, 0], drift: [0.0, -0.05, -0.55], fov: 36, sway: 0.015, tag: '¡A congelar!' },
  sweep: { pos: [0.6, 1.62, 6.3], look: [0, 1.55, 0], drift: [-0.45, -0.02, -0.15], fov: 36, sway: 0.04, tag: 'Barrido de colores' },
  finaleWide: { pos: [0.0, 2.15, 8.2], look: [0, 1.95, 0], drift: [0.1, -0.06, -0.5], fov: 37, sway: 0.05, tag: 'Gran fiesta final' },
  lumiDance: { pos: [-0.3, 1.72, 4.5], look: [-0.72, 1.68, 0], drift: [-0.12, 0.0, 0.12], fov: 33, sway: 0.025, tag: 'Lumi baila' },
  duoSweep: { pos: [1.25, 1.0, 6.3], look: [-0.05, 1.78, 0], drift: [-0.45, 0.08, -0.2], fov: 38, sway: 0.045, tag: 'Dúo y confeti' },
  outroWide: { pos: [-0.25, 2.05, 7.6], look: [0, 1.62, 0], drift: [0.3, -0.05, -0.3], fov: 36, sway: 0.04, tag: 'Adiós' },
  outroPush: { pos: [0.0, 1.66, 5.9], look: [0, 1.5, 0], drift: [0.05, 0.0, -0.3], fov: 35, sway: 0.03, tag: 'Vuelen, vuelen' },
  totoOutro: { pos: [0.36, 1.14, 4.4], look: [0.68, 1.04, 0], drift: [-0.1, 0.05, -0.08], fov: 34, sway: 0.025, tag: 'Toto se despide' },
  lumiOutro: { pos: [-0.35, 1.75, 4.45], look: [-0.7, 1.74, 0], drift: [-0.08, 0.02, 0.08], fov: 33, sway: 0.02, tag: 'Lumi: un beso gigante' },
  duoOutro: { pos: [0.1, 1.58, 6.1], look: [0, 1.5, 0], drift: [0.0, 0.02, 0.35], fov: 35, sway: 0.03, tag: 'Hasta la próxima aventura' },
  finalWide: { pos: [0, 2.05, 8.45], look: [0, 1.92, 0], drift: [0.0, 0.05, 0.7], fov: 36, sway: 0.02, tag: 'Plano final y tarjeta de cierre' },
};

const SECTION_PRESETS = {
  intro: ['introWide', 'twoShot', 'twoShotWide'],
  verse1: ['verseWide', 'lumiMid', 'lumiMidAlt', 'totoMid'],
  chorus1: ['duoWide', 'highCrane', 'lowHero'],
  verse2: ['playWide', 'lumiMid', 'totoClose', 'sideLeft'],
  chorus2: ['playParty', 'duoFront', 'sideLow'],
  bridge: ['skyWide', 'lumiMid2', 'duoWide2', 'highPush', 'sweep'],
  chorus3: ['finaleWide', 'lumiDance', 'duoSweep'],
  outro: ['outroWide', 'outroPush', 'totoOutro', 'lumiOutro', 'duoOutro'],
};
const GENERIC_PRESETS = ['duoWide', 'highCrane', 'lowHero', 'lumiMid', 'duoFront'];

/** Elige n plantillas de una lista conservando la primera (y la última si `keepLast`). */
function pickPresets(list, n, rnd, keepLast = true) {
  if (n <= 0) return [];
  if (n === 1) return [list[0]];
  if (n <= list.length) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const idx = keepLast ? Math.round((i * (list.length - 1)) / (n - 1)) : Math.floor((i * list.length) / n);
      out.push(list[Math.min(list.length - 1, idx)]);
    }
    return out;
  }
  const out = list.slice();
  const mid = list.slice(1, keepLast ? -1 : undefined);
  const src = mid.length ? mid : list;
  let k = Math.floor(rnd() * src.length);
  while (out.length < n - (keepLast ? 1 : 0)) {
    out.push(src[k % src.length]);
    k++;
  }
  if (keepLast) out.splice(Math.max(1, out.length - 1), 0, list[list.length - 1]);
  return out.slice(0, n);
}

/** Reparte [t0, t1] en n planos con duraciones casi iguales y un poco de azar. */
function allocate(t0, t1, n, rnd) {
  const w = Array.from({ length: n }, () => 0.86 + rnd() * 0.28);
  const sum = w.reduce((a, b) => a + b, 0);
  const out = [];
  let acc = 0;
  let cur = t0;
  for (let i = 0; i < n; i++) {
    acc += w[i];
    const end = i === n - 1 ? t1 : t0 + ((t1 - t0) * acc) / sum;
    out.push([cur, end]);
    cur = end;
  }
  return out;
}

/**
 * Genera los planos de cámara del episodio a partir de las secciones reales y
 * de la semilla: siempre hay un plano que cubre cada instante [0, duration].
 */
export function buildShots(meta) {
  const seed = Number(meta.seed ?? 1) || 1;
  const sections = meta.sections ?? [];
  const duration = meta.duration ?? 150;
  const endCardStart = Math.max(0, duration - 4.15);
  const shots = [];

  for (const sec of sections) {
    const sid = sec.id;
    const rnd = mulberry32((seed ^ hashStr(String(sid))) >>> 0);
    const label = String(sec.label ?? sid).split('·')[0].trim();

    if (sid === 'outro') {
      const preEnd = Math.max(sec.start + 4, Math.min(endCardStart, sec.end));
      const preDur = Math.max(0.5, preEnd - sec.start);
      const nPre = clamp(Math.round(preDur / 4.5), 3, 6);
      const pre = pickPresets(SECTION_PRESETS.outro, nPre, rnd, false);
      // el penúltimo plano (beso / dúo) queda siempre al final de la parte cantada
      const times = allocate(sec.start, preEnd, pre.length, rnd);
      pre.forEach((key, i) => {
        shots.push({ ...CAMERA_PRESETS[key], t0: r3(times[i][0]), t1: r3(times[i][1]), tag: `${label} · ${CAMERA_PRESETS[key].tag}`, section: sid });
      });
      shots.push({ ...CAMERA_PRESETS.finalWide, t0: r3(preEnd), t1: 999, tag: `${label} · ${CAMERA_PRESETS.finalWide.tag}`, section: sid });
      continue;
    }

    // Secciones que terminan justo donde empieza el outro: el último plano
    // puede alargarse hasta la tarjeta final para que no quede hueco.
    const next = sections[sections.indexOf(sec) + 1];
    let end = sec.end;
    if (next && next.id === 'outro') end = Math.max(end, Math.min(endCardStart, next.start));
    const dur = Math.max(0.5, end - sec.start);
    const n = clamp(Math.round(dur / 5.0), 2, 6);
    const keys = pickPresets(SECTION_PRESETS[sid] ?? GENERIC_PRESETS, n, rnd);
    const times = allocate(sec.start, end, keys.length, rnd);
    keys.forEach((key, i) => {
      shots.push({ ...CAMERA_PRESETS[key], t0: r3(times[i][0]), t1: r3(times[i][1]), tag: `${label} · ${CAMERA_PRESETS[key].tag}`, section: sid });
    });
  }

  // Salvaguardas: si no hay secciones o hay huecos, cubrir [0, ∞) sin solapes.
  if (!shots.length) {
    shots.push({ ...CAMERA_PRESETS.duoWide, t0: 0, t1: 999, tag: 'Plano general', section: 'all' });
    return shots;
  }
  shots[0].t0 = 0;
  for (let i = 1; i < shots.length; i++) {
    if (shots[i].t0 < shots[i - 1].t1) shots[i].t0 = shots[i - 1].t1;
    if (shots[i].t1 <= shots[i].t0) shots[i].t1 = shots[i].t0 + 0.5;
  }
  shots[shots.length - 1].t1 = 999;
  return shots;
}

export class Timeline {
  constructor(meta) {
    this.meta = meta;
    this.duration = meta.duration;
    this.sections = meta.sections;
    this.lines = meta.lines;
    this.events = meta.events ?? {};
    this.choreo = new Choreography(meta);
    this.colorSchedule = this.choreo.colorSchedule();
    this.sectionStarts = this.sections.slice(1).map((s) => s.start);
    this.shots = buildShots(meta);
    // Ventanas de visualización de subtítulos (nunca se solapan)
    this.display = this.lines.map((l) => ({ start: l.start - 0.1, end: l.end + 0.05 }));
    for (let i = 0; i < this.lines.length; i++) {
      const nextStart = i + 1 < this.lines.length ? this.display[i + 1].start : Infinity;
      this.display[i].end = Math.min(this.display[i].end, nextStart - 0.03);
    }
    this.pickShot = this.pickShot.bind(this);
  }

  envAt(t) {
    let env = this.sections[0].scene;
    for (const s of this.sections) if (t >= s.start) env = s.scene;
    return env;
  }

  sectionAt(t) {
    let cur = this.sections[0];
    for (const s of this.sections) if (t >= s.start) cur = s;
    return cur;
  }

  pickShot(t) {
    for (let i = 0; i < this.shots.length; i++) {
      if (t >= this.shots[i].t0 && t < this.shots[i].t1) return i;
    }
    return this.shots.length - 1;
  }

  shotTimes() {
    return this.shots.filter((s) => s.t0 < this.duration).map((s) => ({ t0: s.t0, t1: Math.min(s.t1, this.duration), tag: s.tag }));
  }

  _camera(t, idx) {
    const sh = this.shots[idx];
    const span = Math.min(sh.t1, this.duration + 1) - sh.t0;
    const u = clamp((t - sh.t0) / span, 0, 1);
    const uu = 0.55 * u + 0.45 * (u * u * (3 - 2 * u));
    const ph = idx * 1.91;
    const sw = sh.sway ?? 0.03;
    return {
      pos: [
        sh.pos[0] + sh.drift[0] * uu + Math.sin(t * 0.55 + ph) * sw,
        sh.pos[1] + sh.drift[1] * uu + Math.sin(t * 0.72 + ph * 2.0) * sw * 0.6,
        sh.pos[2] + sh.drift[2] * uu,
      ],
      look: [sh.look[0], sh.look[1], sh.look[2] ?? 0],
      fov: sh.fov,
      punch: 0.55,
      roll: 0,
    };
  }

  _subtitle(t) {
    for (let i = 0; i < this.lines.length; i++) {
      const w = this.display[i];
      if (t >= w.start && t <= w.end) {
        const aIn = smooth(w.start, w.start + 0.1, t);
        const aOut = 1 - smooth(w.end - 0.08, w.end, t);
        return { line: this.lines[i], alpha: clamp(aIn * aOut, 0, 1) };
      }
    }
    return { line: null, alpha: 0 };
  }

  _colorBubbles(t) {
    const out = Array.from({ length: 6 }, () => ({ alpha: 0, x: 0, y: 0, z: -0.9, scale: 0.3, hex: null }));
    for (const c of this.colorSchedule) {
      if (t < c.t0 - 0.02 || t > c.t1) continue;
      const slot = c.group === 'v2' ? c.idx % 6 : c.idx % 4;
      const pop = easeOutBack(clamp((t - c.t0) / 0.42, 0, 1), 2.2);
      const aIn = smooth(c.t0, c.t0 + 0.18, t);
      const aOut = 1 - smooth(c.t1 - 0.42, c.t1, t);
      const bob = Math.sin(t * 2.2 + slot * 1.3) * 0.08;
      out[slot] = {
        alpha: clamp(aIn * aOut, 0, 1),
        x: c.pos[0] + Math.sin(t * 0.8 + slot) * 0.08,
        y: c.pos[1] + bob + (1 - clamp((t - c.t0) / 0.42, 0, 1)) * 0.35,
        z: -0.85,
        scale: 0.52 * pop * (1 + 0.05 * Math.sin(t * 3 + slot)),
        hex: c.hex ?? null,
      };
    }
    return out;
  }

  /**
   * Estado determinista del fotograma en el instante t (segundos).
   */
  evaluate(t) {
    const tc = clamp(t, 0, this.duration);
    const sec = this.sectionAt(tc);
    const sid = sec.id;
    const env = sec.scene;
    const { lumi, toto, ctx } = this.choreo.states(tc);
    const shotIdx = this.pickShot(tc);
    const camera = this._camera(tc, shotIdx);
    const { pulse, hop } = ctx;
    const ev = this.events;
    const secLen = Math.max(0.1, sec.end - sec.start);
    const rel = (tc - sec.start) / secLen;

    // ---- subtítulos ----
    const sub = this._subtitle(tc);

    // ---- partículas ----
    const isChorus = sid === 'chorus1' || sid === 'chorus2' || sid === 'chorus3';
    const envBubbles = env === 'sky' ? 1.3 : env === 'finale' ? 1.2 : env === 'playhouse' ? 0.82 : 0.95;
    let stream = 0.5;
    if (sid === 'intro') stream = smooth(0.65, 0.8, rel) * 0.95;
    else if (sid === 'verse1') stream = 0.52;
    else if (sid === 'chorus1') stream = 0.55;
    else if (sid === 'verse2') stream = 0.4;
    else if (sid === 'chorus2') stream = 0.58;
    else if (sid === 'bridge') stream = 0.22;
    else if (sid === 'chorus3') stream = 0.85;
    else if (sid === 'outro') stream = tc > this.duration - 4.6 ? 0.9 : 0.5;
    if (ctx.freeze > 0.5) stream *= 0.25;
    const streamOrigin = [-0.44 + (lumi.xOffset ?? 0), 1.82 + (lumi.jump ?? 0) * 1.25, 0.7];

    let notes = 0.3;
    if (sid === 'intro') notes = rel > 0.7 ? 0.25 : 0.1;
    else if (sid === 'verse1') notes = 0.25;
    else if (sid === 'chorus1') notes = 0.8;
    else if (sid === 'verse2') notes = 0.32;
    else if (sid === 'chorus2') notes = 0.82;
    else if (sid === 'bridge') notes = 0.45;
    else if (sid === 'chorus3') notes = 1.0;
    else if (sid === 'outro') notes = 0.55;
    if (ctx.freeze > 0.5) notes *= 0.25;

    const endCardStart = this.duration - 4.15;
    let confetti = 0;
    if (sid === 'chorus3') confetti = 1.0;
    else if (sid === 'outro') confetti = tc > this.duration - 3.9 ? 0.9 : lerp(1.0, 0.28, smooth(sec.start, sec.start + 6.5, tc));
    else if (sid === 'bridge' && tc > sec.end - 0.7) confetti = smooth(sec.end - 0.7, sec.end, tc) * 0.7;

    let sparkle = 0.16 + 0.3 * pulse + (isChorus ? 0.32 : 0) + (env === 'sky' ? 0.3 : 0) + (sid === 'outro' && tc > this.duration - 6 ? 0.2 : 0);
    sparkle = clamp(sparkle, 0, 1);

    // ---- hielo ----
    const fz = ev.freeze ?? { start: this.duration * 0.55, hit: this.duration * 0.58, end: this.duration * 0.62 };
    const iceBurst = tc >= fz.hit - 0.04 ? Math.exp(-Math.max(0, tc - fz.hit) * 2.4) : 0;
    const freezeOverlay = ctx.freeze * 0.72;

    // ---- cortinillas en los cambios de sección ----
    let wipe = null;
    for (const b of this.sectionStarts) {
      const p = (tc - (b - 0.2)) / 0.52;
      if (p > 0 && p < 1) {
        wipe = { p, boundary: b };
        break;
      }
    }

    // ---- vibración ----
    let shake = 0.018 * ctx.clapPulse;
    if (tc >= fz.hit) shake += 0.04 * Math.exp(-(tc - fz.hit) * 4.5);
    if (sid === 'chorus3') shake += 0.008 * pulse;

    return {
      t: tc,
      env,
      section: sid,
      sectionLabel: sec.label,
      shotIndex: shotIdx,
      shotCount: this.shots.length,
      camera,
      pulse,
      beatFraction: ctx.bf,
      hop,
      lumi,
      toto,
      line: sub.line,
      lineAlpha: sub.alpha,
      bubbles: { intensity: envBubbles, count: 1 + 0.25 * pulse },
      sparkle,
      sparkleIntensity: env === 'sky' ? 1.25 : 1,
      notes,
      stream,
      streamOrigin,
      confetti,
      colorBubbles: this._colorBubbles(tc),
      freeze: freezeOverlay,
      iceBurst,
      wipe,
      shake,
      endCardStart,
      progress: tc / this.duration,
    };
  }
}
