/**
 * Utilidades compartidas por los scripts de automatización de Lumi y Toto.
 * (Node 22+, ESM, sin dependencias fuera de las del package.json)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Carga .env del repo sin importar desde dónde se invoque el script.
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

export const P = {
  root: ROOT,
  catalog: path.join(ROOT, 'catalog', 'episodes.json'),
  state: path.join(ROOT, 'state', 'published.json'),
  work: path.join(ROOT, 'work'),
  output: path.join(ROOT, 'output'),
  publicAssets: path.join(ROOT, 'public', 'assets'),
  voice: path.join(ROOT, 'assets', 'voice'),
  audioScript: path.join(ROOT, 'scripts', 'audio', 'build_audio.py'),
  voicesScript: path.join(ROOT, 'scripts', 'audio', 'make_voices.py'),
  songScript: path.join(ROOT, 'scripts', 'generate_song.mjs'),
};

export function log(scope, ...args) {
  console.log(`[${scope}]`, ...args);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------- argumentos ------------------------------- */

function coerce(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}

/** Parsea `--clave valor`, `--clave=valor` y flags `--clave`. */
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 0) {
      out[a.slice(2, eq)] = coerce(a.slice(eq + 1));
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = coerce(next);
      i++;
    }
  }
  return out;
}

/** true si el flag está presente con valor verdadero (o sin valor). */
export function flag(args, name) {
  const v = args[name];
  return v === true || v === 'true' || v === '1' || v === 1;
}

/* --------------------------------- archivos -------------------------------- */

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJson(file, fallback = undefined) {
  try {
    // Tolerar BOM (p. ej. si alguien edita state/published.json en Windows).
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    if (fallback !== undefined && err?.code === 'ENOENT') return fallback;
    throw err;
  }
}

export function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.copyFileSync(tmp, file);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

export function fileSize(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

export function rmIfExists(target) {
  try { fs.rmSync(target, { recursive: true, force: true }); } catch { /* ignore */ }
}

/* ---------------------------------- tiempos -------------------------------- */

export function stamp(date = new Date()) {
  // 2027-01-01T11:00:00.000Z → 20270101-110000
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-').replace('Z', '');
}

/** Reintenta una función asíncrona con espera creciente (backoff exponencial + jitter). */
export async function withRetry(fn, opts = {}) {
  const tries = Math.max(1, Number(opts.tries ?? 3));
  const baseMs = Number(opts.baseMs ?? 2000);
  const maxMs = Number(opts.maxMs ?? 30000);
  const logFn = opts.log ?? (() => {});
  const label = opts.label ?? 'operación';
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    try {
      return await fn(i);
    } catch (err) {
      lastErr = err;
      if (err?.noRetry) break;
      if (i < tries) {
        const wait = Math.min(maxMs, baseMs * 2 ** (i - 1)) * (0.75 + Math.random() * 0.5);
        logFn(`${label}: intento ${i}/${tries} falló (${err?.message || err}). Reintento en ${Math.round(wait / 100) / 10}s…`);
        await sleep(wait);
      }
    }
  }
  throw lastErr;
}

/* --------------------------------- procesos -------------------------------- */

/**
 * Ejecuta un comando y espera a que termine.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{cwd?:string, env?:object, echo?:boolean, timeoutMs?:number}} [opts]
 */
export function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd ?? ROOT,
      env: { ...process.env, ...(opts.env ?? {}) },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let timer = null;
    if (opts.timeoutMs) {
      timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
        err += `\n[timeout] ${cmd} superó ${Math.round(opts.timeoutMs / 1000)}s`;
      }, opts.timeoutMs);
    }
    child.stdout.on('data', (d) => {
      const s = d.toString();
      out += s;
      if (opts.echo) process.stdout.write(s);
    });
    child.stderr.on('data', (d) => {
      const s = d.toString();
      err += s;
      if (opts.echo) process.stderr.write(s);
    });
    child.on('error', (e) => {
      if (timer) clearTimeout(timer);
      reject(new Error(`No se pudo iniciar "${cmd}": ${e.message}`));
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0) resolve({ code, out, err });
      else {
        const e = new Error(`"${cmd} ${args.join(' ')}" terminó con código ${code}: ${(err || out).trim().slice(-1500)}`);
        e.code = code;
        e.stdout = out;
        e.stderr = err;
        reject(e);
      }
    });
  });
}

/** Ejecutable de Python (respeta PYTHON del entorno). */
export function pythonBin() {
  if (process.env.PYTHON) return process.env.PYTHON;
  return process.platform === 'win32' ? 'python' : 'python3';
}

/* --------------------------------- catálogo -------------------------------- */

export function loadCatalog(file = P.catalog) {
  const cat = readJson(file);
  if (!Array.isArray(cat.episodes)) throw new Error('Catálogo inválido: falta episodes[]');
  return cat;
}

export function findEpisode(catalog, id) {
  return catalog.episodes.find((e) => e.id === id) ?? null;
}

/* ---------------------------------- estado --------------------------------- */

export const STATE_VERSION = 2;

export function normalizeState(raw) {
  const st = raw && typeof raw === 'object' ? raw : {};
  const out = {
    version: STATE_VERSION,
    startDate: st.startDate || '2027-01-01',
    updatedAt: st.updatedAt || null,
    episodes: st.episodes && typeof st.episodes === 'object' && !Array.isArray(st.episodes) ? st.episodes : {},
    pendingEmails: Array.isArray(st.pendingEmails) ? st.pendingEmails.filter(Boolean) : [],
    totals: { songs: 0, costUsd: 0 },
    lastRun: st.lastRun || null,
  };
  // Migración del formato antiguo (version 1: published[]).
  if (Array.isArray(st.published)) {
    for (const id of st.published) {
      if (!out.episodes[id]) out.episodes[id] = { status: 'published', publishedAt: null, videoId: null, legacy: true };
    }
  }
  recalcTotals(out);
  return out;
}

export function recalcTotals(state) {
  let songs = 0;
  let cost = 0;
  for (const ep of Object.values(state.episodes)) {
    if (!ep || typeof ep !== 'object') continue;
    if (ep.songProvider && ep.songProvider !== 'none') {
      songs += 1;
      cost += Number(ep.costUsd || 0);
    }
  }
  state.totals = { songs, costUsd: Math.round(cost * 1e6) / 1e6 };
  return state.totals;
}

export function loadState(file = P.state) {
  return normalizeState(readJson(file, {}));
}

export function saveState(state, file = P.state) {
  recalcTotals(state);
  state.version = STATE_VERSION;
  state.updatedAt = new Date().toISOString();
  writeJson(file, state);
  return state;
}

/** Un episodio está publicado cuando tiene videoId real y estado 'published'. */
export function isPublished(state, id) {
  const ep = state.episodes?.[id];
  return !!(ep && ep.status === 'published' && ep.videoId);
}

/**
 * Elige los episodios a procesar: `episodeId` concreto o los `count` primeros
 * del catálogo que aún no estén publicados.
 */
export function selectEpisodes(catalog, state, { count = 1, episodeId = '' } = {}) {
  if (episodeId) {
    const ep = findEpisode(catalog, episodeId);
    if (!ep) throw new Error(`Episodio no encontrado en el catálogo: ${episodeId}`);
    return [ep];
  }
  return catalog.episodes.filter((e) => !isPublished(state, e.id)).slice(0, Math.max(0, Number(count) || 0));
}

/* ----------------------------- resumen de Actions ---------------------------- */

export function appendStepSummary(md) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file || !md) return;
  try {
    fs.appendFileSync(file, md.endsWith('\n') ? md : md + '\n', 'utf8');
  } catch { /* best-effort */ }
}

export function fmtBytes(n) {
  if (!Number.isFinite(n)) return '?';
  if (n > 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n > 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
