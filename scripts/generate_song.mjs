#!/usr/bin/env node
/**
 * Generador de la canción de cada episodio con BlueMetal Music API
 * (voz cantada + instrumental, letra original del catálogo).
 *
 *   POST {base}/v1/music/generations        → { id, status }
 *   GET  {base}/v1/music/generations/{id}   → sondea hasta "succeeded"
 *   GET  audio.url                          → descarga WAV
 *
 * La clave NUNCA se expone al navegador: solo se lee de process.env
 * (BLUEMETAL_API_KEY) en el servidor / GitHub Actions.
 *
 * Uso:
 *   node scripts/generate_song.mjs --episode work/ep-01-am/episode.json
 *   node scripts/generate_song.mjs --id ep-01-am
 *   node scripts/generate_song.mjs --id ep-01-am --offline --song-file C:\ruta\cancion.wav
 *   (flags: --force  regenera aunque exista; --timeout-ms N; --poll-ms N)
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  P, parseArgs, flag, log, sleep, withRetry, readJson, writeJson, ensureDir, fileSize, loadCatalog, findEpisode,
} from './lib/util.mjs';

const SCOPE = 'song';
const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_POLL_MS = 4000;
const FALLBACK_PROMPT =
  "Spanish neutral Latin American children's nursery rhyme pop for toddlers, 118 BPM, cute, warm, joyful; " +
  'clear childlike young female lead vocal, ukulele, glockenspiel, marimba, soft bass, handclaps; ' +
  'no rap, no rock, no EDM; short instrumental intro, verse, chorus, verse, chorus, bridge, final chorus, outro.';

/** Letra con etiquetas de estructura para BlueMetal (30 versos cantados). */
export function buildLyrics(episode) {
  const L = episode.lyrics ?? {};
  const block = (tag, lines, tail = '') => [
    `[${tag}]`,
    ...(lines ?? []).map((l) => String(l).trim()),
    ...(tail ? [tail] : []),
    '',
  ];
  const parts = [
    ...block('Intro', [], '(instrumental: warm glockenspiel, ukulele and soft handclaps)'),
    ...block('Verse 1', L.verse1),
    ...block('Chorus', L.chorus),
    ...block('Verse 2', L.verse2),
    ...block('Chorus', L.chorus),
    ...block('Bridge', L.bridge),
    ...block('Chorus', L.chorus),
    ...block('Outro', L.outro, '(gentle glockenspiel and ukulele fade out)'),
  ];
  return parts.join('\n').trim() + '\n';
}

/** Cuerpo de la petición a BlueMetal para un episodio del catálogo. */
export function buildSongRequest(episode, catalog = null) {
  const stylePrompt =
    episode.stylePrompt || catalog?.stylePrompt || catalog?.meta?.stylePrompt || FALLBACK_PROMPT;
  return {
    prompt: stylePrompt,
    lyrics: buildLyrics(episode),
    enhance: false,
    instrumental: false,
    vocals: 'full',
    min_duration: 135,
    max_duration: 172,
    format: 'wav',
    seed: Number(episode.seed) || 1,
    mode: 'async',
  };
}

class ApiError extends Error {
  constructor(message, { status = 0, noRetry = false } = {}) {
    super(message);
    this.name = 'BlueMetalError';
    this.status = status;
    this.noRetry = noRetry;
  }
}

function apiBase() {
  return (process.env.BLUEMETAL_API_BASE || 'https://api.bluemetal.ai').replace(/\/+$/, '');
}

async function apiFetch(url, options = {}, { timeoutMs = 60000, label = 'BlueMetal' } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { ...options, signal: ctrl.signal });
  } catch (err) {
    clearTimeout(timer);
    throw new ApiError(`${label}: error de red (${err?.name === 'AbortError' ? 'timeout' : err?.message || err})`);
  }
  clearTimeout(timer);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* respuesta no JSON */ }
  if (!res.ok) {
    const detail = (json ? JSON.stringify(json) : text).slice(0, 400);
    const retryable = res.status === 408 || res.status === 409 || res.status === 425 || res.status === 429 || res.status >= 500;
    const hint =
      res.status === 401 || res.status === 403 ? ' — revisa BLUEMETAL_API_KEY' :
      res.status === 402 ? ' — saldo insuficiente en BlueMetal' : '';
    throw new ApiError(`${label} HTTP ${res.status} en ${url.replace(/\?.*$/, '')}${hint}: ${detail}`, {
      status: res.status,
      noRetry: !retryable,
    });
  }
  return json;
}

function getKey() {
  const key = (process.env.BLUEMETAL_API_KEY || '').trim();
  if (!key) {
    throw new ApiError('Falta BLUEMETAL_API_KEY (secreto de GitHub Actions o variable de .env). No se puede generar la canción.', { noRetry: true });
  }
  return key;
}

/** Una generación completa: POST → sondeo → descarga. */
async function generateOnline(episode, catalog, { requestLog, timeoutMs, pollMs }) {
  const base = apiBase();
  const key = getKey();
  const request = buildSongRequest(episode, catalog);

  log(SCOPE, `BlueMetal (${base}) · episodio ${episode.id} · seed ${request.seed} · ${request.min_duration}-${request.max_duration}s`);
  // Misma clave en los reintentos del POST para no crear canciones duplicadas.
  const idemKey = `lumi-${episode.id}-${request.seed}-${randomUUID()}`;
  const created = await withRetry(
    () => apiFetch(`${base}/v1/music/generations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify(request),
    }, { label: 'POST /v1/music/generations' }),
    { tries: 3, baseMs: 3000, maxMs: 20000, label: 'envío de canción', log: (...a) => log(SCOPE, ...a) },
  );
  const id = created?.id || created?.generation?.id || created?.data?.id;
  if (!id) throw new ApiError('BlueMetal no devolvió el id de generación: ' + JSON.stringify(created).slice(0, 300));
  log(SCOPE, `Generación creada: ${id} (estado: ${created.status || '?'})`);

  // Sondeo con tolerancia a fallos de red puntuales.
  const deadline = Date.now() + timeoutMs;
  let gen = created;
  let lastStatus = '';
  let netFails = 0;
  while (true) {
    const status = String(gen?.status || '').toLowerCase();
    if (status === 'succeeded' || status === 'completed') break;
    if (status === 'failed' || status === 'error' || status === 'cancelled' || status === 'canceled') {
      throw new ApiError(`La generación ${id} falló: ${JSON.stringify(gen.error || gen).slice(0, 400)}`);
    }
    if (Date.now() > deadline) {
      throw new ApiError(`Tiempo de espera agotado para la generación ${id} (último estado: ${status || 'desconocido'})`);
    }
    if (status !== lastStatus) {
      lastStatus = status;
      log(SCOPE, `  estado: ${status || 'en cola'}…`);
    }
    await sleep(pollMs);
    try {
      gen = await apiFetch(`${base}/v1/music/generations/${id}`, {
        headers: { Authorization: `Bearer ${key}` },
      }, { label: 'GET generación', timeoutMs: 45000 });
      netFails = 0;
    } catch (err) {
      if (err instanceof ApiError && err.noRetry) throw err;
      netFails += 1;
      log(SCOPE, `  sondeo falló (${err?.message || err}); reintento ${netFails}/5`);
      if (netFails >= 5) throw err;
    }
  }

  const audioUrl = gen?.audio?.url || gen?.result?.audio?.url || gen?.output?.audio?.url;
  if (!audioUrl) throw new ApiError('La generación terminó pero no incluye audio.url: ' + JSON.stringify(gen).slice(0, 300));
  const expected = Number(gen?.audio?.bytes || 0);
  log(SCOPE, `Canción lista (${gen?.audio?.duration ?? '?'}s). Descargando WAV…`);

  const buf = await withRetry(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180000);
    try {
      const res = await fetch(audioUrl, { signal: ctrl.signal });
      if (!res.ok) {
        const e = new Error(`descarga del WAV HTTP ${res.status}`);
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) e.noRetry = true;
        throw e;
      }
      return Buffer.from(await res.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  }, { tries: 3, baseMs: 2500, maxMs: 15000, label: 'descarga del WAV', log: (...a) => log(SCOPE, ...a) });

  if (buf.length < 100_000) throw new ApiError(`El WAV descargado es demasiado pequeño (${buf.length} bytes)`);
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') {
    // Algunos formatos pueden venir comprimidos; se valida con FFmpeg al mezclar.
    log(SCOPE, 'Aviso: la descarga no empieza por "RIFF" (se validará al procesar el audio).');
  }
  if (expected && Math.abs(buf.length - expected) > Math.max(4096, expected * 0.02)) {
    log(SCOPE, `Aviso: tamaño descargado ${buf.length} B vs esperado ${expected} B.`);
  }
  const result = {
    id,
    status: gen.status,
    audio: { duration: gen?.audio?.duration ?? null, format: gen?.audio?.format ?? null, sample_rate: gen?.audio?.sample_rate ?? null, bytes: buf.length },
    usage: gen?.usage ?? null,
    quoted_amount_usd: gen?.quoted_amount_usd ?? null,
    error: null,
    vocals: gen?.vocals ?? request.vocals,
    min_duration: gen?.min_duration ?? request.min_duration,
    max_duration: gen?.max_duration ?? request.max_duration,
    model: gen?.model ?? null,
  };
  writeJson(requestLog, result);
  return { buf, result, duration: Number(gen?.audio?.duration || 0), costUsd: Number(result.usage?.amount_usd ?? result.quoted_amount_usd ?? 0.004), request };
}

/**
 * Genera (o reutiliza / copia en modo offline) la canción bruta del episodio.
 * @param {object} opts
 * @param {object} opts.episode  episodio del catálogo
 * @param {string} opts.workDir  carpeta de trabajo del episodio
 * @param {object} [opts.catalog]
 * @param {boolean} [opts.offline]
 * @param {string} [opts.songFile]
 * @param {boolean} [opts.force]
 */
export async function generateSong(opts) {
  const { episode, workDir, catalog = null, offline = false, songFile = '', force = false } = opts;
  ensureDir(workDir);
  const outWav = path.join(workDir, 'song_raw.wav');
  const metaFile = path.join(workDir, 'song_meta.json');
  const requestLog = path.join(workDir, 'bluemetal_result.json');
  const requestFile = path.join(workDir, 'song_request.json');
  const timeoutMs = Number(opts.timeoutMs || process.env.BLUEMETAL_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  const pollMs = Number(opts.pollMs || process.env.BLUEMETAL_POLL_MS || DEFAULT_POLL_MS);

  if (!offline && !force && fileSize(outWav) > 500_000 && fs.existsSync(metaFile)) {
    const meta = readJson(metaFile);
    log(SCOPE, `Canción ya generada para ${episode.id}: ${meta.provider} ${meta.generationId || ''} (${(fileSize(outWav) / 1048576).toFixed(1)} MB). Se reutiliza (usa --force-song para regenerar).`);
    return { ...meta, reused: true, rawPath: outWav };
  }

  if (offline) {
    if (!songFile) throw new Error('Modo offline: indica --song-file <ruta.wav> (o define OFFLINE_SONG_FILE).');
    const src = path.resolve(songFile);
    if (fileSize(src) < 100_000) throw new Error(`Modo offline: el archivo de canción no existe o es demasiado pequeño: ${src}`);
    const buf = fs.readFileSync(src);
    const tmp = outWav + '.tmp';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, outWav);
    const meta = {
      episodeId: episode.id,
      provider: 'offline',
      generationId: null,
      status: 'succeeded',
      format: path.extname(src).replace('.', '').toLowerCase() || 'wav',
      duration: null,
      bytes: buf.length,
      costUsd: 0,
      source: path.basename(src),
      createdAt: new Date().toISOString(),
      note: 'Canción de prueba offline (no gastó créditos de BlueMetal).',
    };
    writeJson(metaFile, meta);
    log(SCOPE, `Canción offline copiada: ${path.basename(src)} → ${path.relative(P.root, outWav)} (${(buf.length / 1048576).toFixed(1)} MB)`);
    return { ...meta, reused: false, rawPath: outWav };
  }

  const writeRequest = buildSongRequest(episode, catalog);
  writeJson(requestFile, { ...writeRequest, lyrics: buildLyrics(episode) });

  // Hasta 3 generaciones completas: una generación fallida no se cobra según BlueMetal.
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { buf, result, duration, costUsd } = await generateOnline(episode, catalog, { requestLog, timeoutMs, pollMs });
      const tmp = outWav + '.tmp';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, outWav);
      const meta = {
        episodeId: episode.id,
        provider: 'bluemetal',
        generationId: result.id,
        status: 'succeeded',
        format: 'wav',
        duration: duration || null,
        bytes: buf.length,
        costUsd,
        seed: writeRequest.seed,
        createdAt: new Date().toISOString(),
      };
      writeJson(metaFile, meta);
      log(SCOPE, `Canción guardada: ${path.relative(P.root, outWav)} (${(buf.length / 1048576).toFixed(1)} MB, ${duration || '?'}s, coste $${costUsd})`);
      return { ...meta, reused: false, rawPath: outWav };
    } catch (err) {
      lastErr = err;
      if (err?.noRetry) break;
      log(SCOPE, `Generación ${attempt}/3 falló: ${err?.message || err}`);
      if (attempt < 3) await sleep(5000 * attempt);
    }
  }
  throw lastErr;
}

/* ----------------------------------- CLI ---------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  try {
    const catalog = loadCatalog();
    let episode = null;
    if (args.episode && fs.existsSync(String(args.episode))) {
      episode = readJson(String(args.episode));
      episode.topic = episode.topic ?? episode.topicTag;
    }
    const id = args.id || args['episode-id'] || episode?.id;
    if (!id) throw new Error('Indica --episode work/<id>/episode.json o --id <episodeId>');
    if (!episode) episode = findEpisode(catalog, id);
    if (!episode) throw new Error(`Episodio no encontrado: ${id}`);
    const workDir = args['work-dir'] ? path.resolve(String(args['work-dir'])) : path.join(P.work, id);
    const meta = await generateSong({
      episode,
      workDir,
      catalog,
      offline: flag(args, 'offline'),
      songFile: String(args['song-file'] || process.env.OFFLINE_SONG_FILE || ''),
      force: flag(args, 'force') || flag(args, 'force-song'),
      timeoutMs: args['timeout-ms'],
      pollMs: args['poll-ms'],
    });
    console.log(JSON.stringify({ ok: true, id, provider: meta.provider, costUsd: meta.costUsd, reused: !!meta.reused, rawPath: meta.rawPath }));
  } catch (err) {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  }
}
