#!/usr/bin/env node
/**
 * Autocomprobación offline del repositorio (sin claves, sin red, sin gastar):
 *   - catálogo de 360 episodios (fechas, dos por día, títulos/letras únicos)
 *   - límites de YouTube (título ≤ 100, descripción ≤ 5000, etiquetas ≤ 500)
 *   - cero emoji en los textos que se dibujan en el canvas
 *   - letra estructurada para BlueMetal (30 versos cantados, etiquetas)
 *   - metadatos de miniatura y paletas válidas
 *   - coreografía + timeline: 360 episodios × instantes de muestra, sin NaN y
 *     con planos de cámara que cubren [0, duración] sin huecos
 *   - archivos estáticos (voces, fuentes, avatar) y scripts del package.json
 *
 * Uso: npm test   (node scripts/selftest.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, P, loadCatalog, loadState, normalizeState, readJson, log,
} from './lib/util.mjs';
import { buildLyrics, buildSongRequest } from './generate_song.mjs';
import { buildThumbMeta } from './build_episode.mjs';
import { sanitizeMetadata, resolvePrivacyStatus, ALLOWED_PRIVACY } from './upload_youtube.mjs';
import { Timeline } from '../src/timeline.js';
import { normalizeTheme } from '../src/scenes/theme.js';

const failures = [];
const passes = [];
function check(cond, msg) {
  if (cond) passes.push(msg);
  else failures.push(msg);
}
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/* ------------------------------- 1. catálogo ------------------------------- */
const catalog = loadCatalog();
const eps = catalog.episodes;
check(eps.length === 360, `catálogo con 360 episodios (hay ${eps.length})`);
check(typeof catalog.stylePrompt === 'string' && catalog.stylePrompt.length > 100, 'stylePrompt presente en el catálogo');

const ids = new Set(eps.map((e) => e.id));
const titles = new Set(eps.map((e) => e.videoTitle));
const songTitles = new Set(eps.map((e) => e.songTitle));
check(ids.size === eps.length, 'ids de episodio únicos');
check(titles.size === eps.length, `títulos de video únicos (${titles.size}/${eps.length})`);
check(songTitles.size === eps.length, `títulos de canción únicos (${songTitles.size}/${eps.length})`);

// Fechas: 180 días consecutivos, 2 episodios por día (am/pm)
const days = new Map();
for (const e of eps) {
  const k = e.date;
  if (!days.has(k)) days.set(k, []);
  days.get(k).push(e.slot);
}
check(days.size === 180, `180 días distintos (hay ${days.size})`);
let dayOk = true;
for (const [, slots] of days) {
  if (slots.length !== 2 || slots[0] !== 'am' || slots[1] !== 'pm') dayOk = false;
}
check(dayOk, 'exactamente 2 episodios por día (am + pm)');
{
  const sorted = [...days.keys()].sort();
  const first = new Date(`${sorted[0]}T00:00:00Z`).getTime();
  let contiguous = true;
  for (let i = 0; i < sorted.length; i++) {
    if (new Date(`${sorted[i]}T00:00:00Z`).getTime() - first !== i * 86400000) contiguous = false;
  }
  check(contiguous, `fechas consecutivas sin huecos (${sorted[0]} → ${sorted[sorted.length - 1]})`);
}

/* --------------------------- 2. reglas por episodio -------------------------- */
const badLimits = [];
const badEmoji = [];
const badHex = [];
const badLyrics = [];
const badLyricsTags = [];
const badThumb = [];
for (const e of eps) {
  const title = String(e.videoTitle || '');
  const desc = String(e.description || '');
  if (!title || title.length > 100) badLimits.push(`${e.id}: título ${title.length}`);
  if (!desc || desc.length > 5000) badLimits.push(`${e.id}: descripción ${desc.length}`);
  const tagsLen = (e.tags || []).join(',').length;
  if (!Array.isArray(e.tags) || e.tags.length < 5 || tagsLen > 500) badLimits.push(`${e.id}: etiquetas ${tagsLen}`);
  if (!EMOJI_RE.test(title) || !EMOJI_RE.test(desc)) badLimits.push(`${e.id}: falta emoji en título/descripción de YouTube`);

  // Texto que se dibuja en el canvas (WebGL) → sin emoji (fuentes de Linux)
  const canvasTexts = [
    ['songTitle', e.songTitle], ['endCard.thanks', e.endCard?.thanks], ['endCard.sub', e.endCard?.sub],
    ...Object.entries(e.thumbnail || {}).filter(([k]) => typeof e.thumbnail[k] === 'string').map(([k, v]) => [`thumbnail.${k}`, v]),
    ...Object.entries(e.sectionLabels || {}).map(([k, v]) => [`sectionLabels.${k}`, v]),
    ['hook', e.hook],
  ];
  for (const [where, text] of canvasTexts) {
    if (EMOJI_RE.test(String(text || ''))) badEmoji.push(`${e.id} ${where}: ${text}`);
    if (!String(text || '').trim()) badLimits.push(`${e.id}: ${where} vacío`);
  }

  const L = e.lyrics || {};
  if (![L.verse1, L.chorus, L.verse2, L.bridge, L.outro].every((a) => Array.isArray(a) && a.length >= 4 && a.every((l) => String(l).trim()))) {
    badLyrics.push(e.id);
  }
  if ((L.bridge || []).length !== 6) badLyrics.push(`${e.id} (puente ${(L.bridge || []).length})`);
  const tagged = buildLyrics(e);
  for (const tag of ['[Intro]', '[Verse 1]', '[Chorus]', '[Verse 2]', '[Bridge]', '[Outro]']) {
    if (!tagged.includes(tag)) badLyricsTags.push(`${e.id} sin ${tag}`);
  }
  const sung = tagged.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('[') && !l.startsWith('('));
  if (sung.length !== 30) badLyricsTags.push(`${e.id}: ${sung.length} versos cantados (esperado 30)`);

  // Paleta / miniatura
  const pal = e.palette || {};
  const hexes = [pal.accent, pal.fog, pal.ink, pal.hemi?.[0], pal.hemi?.[1], pal.dir?.[0], ...(pal.bg || []), ...(pal.bubbles || [])];
  if (hexes.some((h) => !HEX_RE.test(String(h || '')))) badHex.push(e.id);
  if ((pal.bubbles || []).length < 6 || (pal.bg || []).length < 3) badHex.push(`${e.id} (len paleta)`);
  const th = e.thumbnail || {};
  for (const k of ['big', 'small', 'corner', 'eyebrow', 'bigColor', 'smallColor']) {
    if (!th[k]) badThumb.push(`${e.id}: thumbnail.${k}`);
  }
  if (!HEX_RE.test(String(th.bigColor || '')) || !HEX_RE.test(String(th.smallColor || ''))) badThumb.push(`${e.id}: color de miniatura`);
  if (!Number.isInteger(e.seed) || e.seed < 1 || e.seed > 999999) badThumb.push(`${e.id}: seed ${e.seed}`);
  const tm = buildThumbMeta(e);
  if (!HEX_RE.test(String(tm.theme.accent || '')) || !tm.theme.decor) badThumb.push(`${e.id}: thumb meta`);
  const req = buildSongRequest(e, catalog);
  if (!req.lyrics.includes('[Bridge]') || req.min_duration !== 135 || req.max_duration !== 172 || req.vocals !== 'full' || req.enhance !== false) {
    badLyricsTags.push(`${e.id}: petición de canción inesperada`);
  }
}
check(badLimits.length === 0, `límites de YouTube y campos no vacíos${badLimits.length ? ': ' + badLimits.slice(0, 5).join(' | ') : ''}`);
check(badEmoji.length === 0, `cero emoji en textos del canvas${badEmoji.length ? ': ' + badEmoji.slice(0, 5).join(' | ') : ''}`);
check(badHex.length === 0, `paletas hexadecimales válidas${badHex.length ? ': ' + badHex.slice(0, 5).join(' | ') : ''}`);
check(badLyrics.length === 0 && badLyricsTags.length === 0, `letras completas y estructuradas (30 versos cantados)${[...badLyrics, ...badLyricsTags].length ? ': ' + [...badLyrics, ...badLyricsTags].slice(0, 5).join(' | ') : ''}`);
check(badThumb.length === 0, `miniaturas y semillas válidas${badThumb.length ? ': ' + badThumb.slice(0, 5).join(' | ') : ''}`);

/* ---------------------- 3. metadatos de subida / privacidad ---------------------- */
{
  const long = sanitizeMetadata({ title: 'x'.repeat(150), description: 'y'.repeat(6000), tags: Array.from({ length: 80 }, (_, i) => `etiqueta larga ${i}`) });
  check(long.title.length <= 100 && long.description.length <= 5000 && long.totalTagChars <= 500, 'sanitizeMetadata respeta los límites de YouTube');
  const okMeta = eps.map((e) => sanitizeMetadata({ title: e.videoTitle, description: e.description, tags: e.tags }));
  check(okMeta.every((m) => m.tags.length >= 8), 'todas las etiquetas caben en 500 caracteres sin recortes');
  check(okMeta.every((m, i) => m.title === eps[i].videoTitle), 'títulos de YouTube sin recortes');
  check(okMeta.every((m, i) => m.description === eps[i].description.trim()), 'descripciones de YouTube sin recortes');
}
{
  const saved = process.env.YOUTUBE_PRIVACY;
  delete process.env.YOUTUBE_PRIVACY;
  check(resolvePrivacyStatus() === 'private', 'privacidad por defecto = private');
  process.env.YOUTUBE_PRIVACY = 'public';
  check(resolvePrivacyStatus() === 'public', 'YOUTUBE_PRIVACY=public se respeta');
  let threw = false;
  try { resolvePrivacyStatus('inventada'); } catch { threw = true; }
  check(threw, 'privacidad inválida rechazada');
  if (saved === undefined) delete process.env.YOUTUBE_PRIVACY; else process.env.YOUTUBE_PRIVACY = saved;
  check(ALLOWED_PRIVACY.join(',') === 'private,unlisted,public', 'estados de privacidad permitidos');
}

/* -------------------- 4. coreografía + timeline (360 episodios) -------------------- */
const SECTION_IDS = ['intro', 'verse1', 'chorus1', 'verse2', 'chorus2', 'bridge', 'chorus3', 'outro'];
const SCENES = { intro: 'garden', verse1: 'garden', chorus1: 'garden', verse2: 'playhouse', chorus2: 'playhouse', bridge: 'sky', chorus3: 'finale', outro: 'finale' };
const COLORS = [
  { name: 'rojo', hex: '#ff5a5f' }, { name: 'naranja', hex: '#ff9f1c' }, { name: 'amarillo', hex: '#ffd23f' },
  { name: 'verde', hex: '#3ddc84' }, { name: 'azul', hex: '#3a86ff' }, { name: 'morado', hex: '#9b5de5' }, { name: 'rosa', hex: '#ff6fb5' },
];

function wordsFor(text, start, end) {
  const toks = String(text).split(/\s+/).filter(Boolean);
  const span = Math.max(0.4, end - start);
  const weights = toks.map((t) => Math.max(2, t.replace(/[^\p{L}\p{N}]/gu, '').length + 1));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let cur = start;
  return toks.map((t, i) => {
    const d = (span * weights[i]) / sum;
    const w = { t, s: Math.round(cur * 1000) / 1000, e: Math.round((cur + d * 0.92) * 1000) / 1000 };
    cur += d;
    return w;
  });
}

function makeMeta(ep, duration = 150) {
  const bounds = [0, 8.6, 22.8, 36.6, 51.8, 65.8, 83.6, 98.4, duration];
  const rnd = (() => { let a = ep.seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const sections = SECTION_IDS.map((id, i) => ({ id, label: ep.sectionLabels?.[id] || id, scene: SCENES[id], start: bounds[i], end: bounds[i + 1] }));
  const L = ep.lyrics;
  const plan = [
    ['verse1', 'song', L.verse1], ['chorus1', 'song', L.chorus], ['verse2', 'song', L.verse2], ['chorus2', 'song', L.chorus],
    ['bridge', 'song', L.bridge], ['chorus3', 'song', L.chorus], ['outro', 'song', L.outro],
  ];
  const lines = [];
  const spTexts = { sp1: ['lumi', '¡Hola, amigos! Soy Lumi.'], sp2: ['toto', '¡Y yo soy Toto! ¡Qué alegría verte!'], sp3: ['lumi', '¿Listos para cantar?'], sp4: ['toto', '¡Sí, sí! ¡Vamos!'], sp5: ['lumi', '¡Adiós, amigos! ¡Un beso gigante!'], sp6: ['toto', '¡Hasta la próxima aventura!'] };
  let n = 0;
  for (const [sid, who, text] of [['intro', 'lumi', spTexts.sp1[1]], ['intro', 'toto', spTexts.sp2[1]], ['intro', 'lumi', spTexts.sp3[1]], ['intro', 'toto', spTexts.sp4[1]]]) {
    n++;
    const s = 0.7 + (n - 1) * 1.55;
    const e = s + 1.25;
    lines.push({ id: `sp${n}`, kind: 'speech', section: sid, who, text, start: s, end: e, words: wordsFor(text, s + 0.05, e - 0.05) });
  }
  let lineNo = 0;
  for (const [sid, kind, arr] of plan) {
    const sec = sections.find((x) => x.id === sid);
    const bridge = sid === 'bridge';
    const spStart = bridge ? sec.start + 2.2 : sec.start + 0.5;
    const spEnd = sid === 'outro' ? duration - 4.5 : sec.end - 0.45;
    const total = arr.length;
    const slot = (spEnd - spStart) / total;
    arr.forEach((text, i) => {
      lineNo++;
      const start = Math.round((spStart + i * slot) * 1000) / 1000;
      const end = Math.round((start + Math.min(3.6, slot - 0.32)) * 1000) / 1000;
      lines.push({ id: `l${String(lineNo).padStart(2, '0')}`, kind, section: sid, who: 'both', text, start, end, words: wordsFor(text, start + 0.04, end) });
    });
  }
  // despedida hablada dentro del outro
  {
    const outro = sections.find((x) => x.id === 'outro');
    const s5 = outro.start + 0.25;
    lines.push({ id: 'sp5', kind: 'speech', section: 'outro', who: 'lumi', text: spTexts.sp5[1], start: s5, end: s5 + 1.3, words: wordsFor(spTexts.sp5[1], s5 + 0.05, s5 + 1.25) });
    const s6 = duration - 3.95;
    lines.push({ id: 'sp6', kind: 'speech', section: 'outro', who: 'toto', text: spTexts.sp6[1], start: s6, end: s6 + 1.3, words: wordsFor(spTexts.sp6[1], s6 + 0.05, s6 + 1.25) });
  }
  // los versos del outro no deben pisar sp5/sp6: recolocarlos antes
  const outroSong = lines.filter((l) => l.kind === 'song' && l.section === 'outro');
  const outro = sections.find((x) => x.id === 'outro');
  const oStart = outro.start + 1.9;
  const oEnd = duration - 4.6;
  const oSlot = (oEnd - oStart) / outroSong.length;
  outroSong.forEach((l, i) => {
    l.start = Math.round((oStart + i * oSlot) * 1000) / 1000;
    l.end = Math.round((l.start + Math.min(1.5, oSlot - 0.12)) * 1000) / 1000;
    l.words = wordsFor(l.text, l.start + 0.03, l.end);
  });
  const bridgeSec = sections.find((x) => x.id === 'bridge');
  const br = lines.filter((l) => l.kind === 'song' && l.section === 'bridge');
  const countBells = [];
  [0, 1].forEach((k) => {
    const w = br[k].words;
    const nums = w.filter((x) => /^(uno|dos|tres)[,;]?$/i.test(x.t)).slice(0, 3);
    (nums.length === 3 ? nums.map((x) => x.s) : [br[k].start + 0.1, br[k].start + 0.6, br[k].start + 1.1]).forEach((t) => countBells.push(Math.round(t * 1000) / 1000));
  });
  const clapLine = br[2];
  const clapWords = clapLine.words.filter((x) => /clac/i.test(x.t)).map((x) => x.s);
  const claps = clapWords.length >= 2 ? clapWords.slice(0, 3) : [clapLine.start + 0.4, clapLine.start + 0.9, clapLine.start + 1.4];
  const fzLine = br[3];
  const freeze = { start: Math.round((fzLine.start - 0.55) * 1000) / 1000, hit: Math.round((fzLine.start + 0.5) * 1000) / 1000, end: Math.round((fzLine.start + 1.75) * 1000) / 1000 };
  const v2 = lines.filter((l) => l.kind === 'song' && l.section === 'verse2');
  const verse2Colors = [];
  for (let i = 0; i < 6; i++) {
    const w = v2[Math.min(3, Math.floor(i / 1.5))].words;
    const c = COLORS[(ep.seed + i * 3) % COLORS.length];
    verse2Colors.push({ t: Math.round((w[i % w.length].s) * 1000) / 1000, name: c.name, hex: c.hex });
  }
  const bridgeColors = [0, 1, 2, 3].map((i) => {
    const w = br[4 + (i >= 2 ? 1 : 0)].words;
    const c = COLORS[(ep.seed + 2 + i * 2) % COLORS.length];
    return { t: Math.round(w[Math.min(w.length - 1, i % 3)].s * 1000) / 1000, name: c.name, hex: c.hex };
  });
  const env = new Float32Array(Math.ceil(duration * 50) + 2);
  for (let i = 0; i < env.length; i++) env[i] = 0.15 + rnd() * 0.8;
  return {
    episodeId: ep.id, seed: ep.seed, title: ep.songTitle, videoTitle: ep.videoTitle, subtitle: 'Lumi y Toto · Canción infantil original',
    language: 'es', bpm: 118, beatPeriod: 60 / 118, beatOffset: 0.08, barPeriod: (60 / 118) * 4, duration, envelopeHz: 50,
    envelope: Array.from(env), titleEyebrow: 'CANCIÓN INFANTIL ORIGINAL', titleSub: 'con Lumi y Toto',
    endCard: ep.endCard, theme: normalizeTheme({ ...(ep.palette || {}), decor: ep.decor }),
    sceneOrder: ['garden', 'playhouse', 'sky', 'finale'], sections, lines, events: { countBells, claps, freeze, verse2Colors, bridgeColors },
    sfx: [], alignment: { method: 'synthetic', coverage: 1 }, sources: {},
  };
}

let choreoFailures = 0;
let firstChoreoError = '';
let evalCount = 0;
const t0 = Date.now();
for (const ep of eps) {
  try {
    const meta = makeMeta(ep);
    const tl = new Timeline(meta);
    // Cobertura de planos
    const sh = tl.shots;
    if (sh.length < 9) throw new Error('muy pocos planos');
    if (sh[0].t0 !== 0) throw new Error('el primer plano no empieza en 0');
    for (let i = 0; i < sh.length; i++) {
      if (!(sh[i].t1 > sh[i].t0)) throw new Error(`plano ${i} con duración <= 0`);
      if (i > 0 && Math.abs(sh[i].t0 - sh[i - 1].t1) > 1e-6) throw new Error(`hueco/solape entre planos ${i - 1} y ${i}`);
    }
    if (sh[sh.length - 1].t1 < meta.duration + 5) throw new Error('el último plano no cubre el final');
    const times = [0, 0.3, 2.5, 6.05, 8.4, 9, 15, 22.6, 23, 30, 36.4, 40, 51.6, 55, 65.6, 70, 75, 80, 84, 90, 98.2, 99, 100.5, 103, meta.duration - 5, meta.duration - 3, meta.duration - 1, meta.duration - 0.05, meta.duration];
    const bridgeSec = meta.sections.find((s) => s.id === 'bridge');
    for (let k = 0; k <= 8; k++) times.push(bridgeSec.start + ((bridgeSec.end - bridgeSec.start) * k) / 8);
    for (const t of times) {
      if (t < 0 || t > meta.duration) continue;
      const st = tl.evaluate(t);
      evalCount++;
      const nums = [
        st.camera.pos[0], st.camera.pos[1], st.camera.pos[2], st.camera.look[0], st.camera.look[1], st.camera.look[2], st.camera.fov,
        st.pulse, st.hop, st.lumi.jump, st.lumi.bob, st.lumi.rootYaw, st.lumi.arms.R.raise, st.lumi.arms.L.raise, st.lumi.headTilt, st.lumi.mouth.open,
        st.toto.jump, st.toto.wings, st.toto.tailWag, st.toto.bulbPulse, st.toto.arms.R.raise, st.toto.mouth.open,
        st.bubbles.intensity, st.sparkle, st.notes, st.stream, st.confetti, st.freeze, st.iceBurst, st.shake, st.lineAlpha, st.endCardStart,
      ];
      if (nums.some((x) => typeof x !== 'number' || !Number.isFinite(x))) throw new Error(`NaN/infinito en t=${t.toFixed(2)}`);
      for (const cb of st.colorBubbles) {
        if (!Number.isFinite(cb.alpha) || !Number.isFinite(cb.x) || !Number.isFinite(cb.scale)) throw new Error(`colorBubble no finita en t=${t.toFixed(2)}`);
      }
      if (st.lumi.arms.R.raise < 0 || st.toto.arms.L.raise < 0) throw new Error(`brazo con raise negativo en t=${t.toFixed(2)}`);
    }
  } catch (err) {
    choreoFailures++;
    if (!firstChoreoError) firstChoreoError = `${ep.id}: ${err?.message || err}`;
  }
}
const evalMs = Date.now() - t0;
check(choreoFailures === 0, `coreografía + timeline sin errores en 360 episodios (${evalCount} instantes, ${evalMs} ms)${firstChoreoError ? ' → ' + firstChoreoError : ''}`);

/* ------------------------------ 5. estado y assets ----------------------------- */
const stateRaw = readJson(P.state, null);
check(!!stateRaw, 'state/published.json existe y es JSON válido');
const st = normalizeState(stateRaw);
check(st.version === 2, 'state/published.json usa el formato v2');
check(typeof st.episodes === 'object' && Array.isArray(st.pendingEmails) && typeof st.totals?.songs === 'number', 'estado con episodes/pendingEmails/totals');
const stIds = Object.keys(st.episodes);
check(stIds.every((id) => ids.has(id) || id === 'ep-01-am'), 'todos los ids del estado existen en el catálogo');
check(stIds.every((id) => { const r = st.episodes[id]; return !r || r.status !== 'published' || (typeof r.videoId === 'string' && r.videoId.length > 4); }), 'episodios publicados del estado tienen videoId');

for (let i = 1; i <= 6; i++) {
  const f = path.join(P.voice, `sp${i}.mp3`);
  check(fs.statSync(f, { throwIfNoEntry: false })?.size > 5000, `voz cacheada assets/voice/sp${i}.mp3`);
}
check(fs.existsSync(path.join(ROOT, 'public', 'fonts', 'fonts.css')), 'fuentes locales public/fonts/fonts.css');
const fontCss = fs.readFileSync(path.join(ROOT, 'public', 'fonts', 'fonts.css'), 'utf8');
const missingFonts = [...fontCss.matchAll(/url\(['"]?\.\/([^'")]+)['"]?\)/g)].map((m) => m[1]).filter((f) => !fs.existsSync(path.join(ROOT, 'public', 'fonts', f)));
check(missingFonts.length === 0, `todos los woff2 referenciados por fonts.css existen${missingFonts.length ? ': ' + missingFonts.join(', ') : ''}`);

// Scripts de package.json → archivos presentes
{
  const pkg = readJson(path.join(ROOT, 'package.json'));
  const missing = [];
  for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
    const m = String(cmd).match(/(?:node|python3?)\s+(scripts\/[\w./-]+)/);
    if (m && !fs.existsSync(path.join(ROOT, m[1]))) missing.push(`${name} → ${m[1]}`);
  }
  check(missing.length === 0, `scripts de package.json apuntan a archivos existentes${missing.length ? ': ' + missing.join(', ') : ''}`);
  for (const dep of ['three', 'playwright-core', 'nodemailer', 'dotenv', 'express', 'vite']) {
    const all = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    check(!!all[dep], `dependencia declarada: ${dep}`);
  }
}

// Archivos esenciales del repo
for (const rel of ['index.html', 'thumbnail.html', 'src/main.js', 'src/hud.js', 'src/timeline.js', 'src/choreography.js', 'src/thumbnail.js', 'src/scenes/world.js', 'src/scenes/theme.js', 'scripts/lib/util.mjs', 'scripts/lib/browser.mjs', 'scripts/audio/align_lyrics.py', 'scripts/audio/build_audio.py', 'scripts/audio/make_voices.py']) {
  check(fs.existsSync(path.join(ROOT, rel)), `archivo presente: ${rel}`);
}

/* ---------------------------------- resumen --------------------------------- */
log('selftest', `${passes.length} comprobaciones OK, ${failures.length} fallos`);
if (failures.length) {
  console.error('\nFALLOS:');
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('✓ Selftest OK');
