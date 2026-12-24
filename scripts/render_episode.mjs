#!/usr/bin/env node
/**
 * Renderizador offline por trozos (chunks) del episodio:
 *   1. Sirve la app compilada (work/<id>/app) en un puerto local.
 *   2. Abre Chrome headless (?render=1) y captura los fotogramas del chunk con
 *      `window.__render.captureFrames(t0, n, 1/fps, q)` (la escena es una
 *      función pura de t: cámara, personajes, partículas, karaoke, HUD…).
 *   3. Cada chunk se codifica a H.264 (sin audio) → work/<id>/chunks/part_NN.mp4
 *      (si ya existe se reutiliza: el render se puede reanudar).
 *   4. Concatena los chunks sin recodificar y añade el audio master
 *      (work/<id>/audio/final_mix.wav → AAC 192 kbps) → output/<id>.mp4.
 *
 * Uso:
 *   node scripts/render_episode.mjs --id ep-01-am [--lite] [--software]
 *        [--chunk 15] [--fps 30] [--crf 19] [--preset veryfast] [--batch 2]
 *        [--out output/ep-01-am.mp4] [--force] [--max-seconds N]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ROOT, P, parseArgs, flag, log, readJson, writeJson, ensureDir, fileSize, run, loadCatalog, findEpisode, sleep, fmtBytes, fmtDuration,
} from './lib/util.mjs';
import { serveDir, launchBrowser } from './lib/browser.mjs';

const SCOPE = 'render';
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

function killTree(child) {
  try { child.kill('SIGKILL'); } catch { /* ignore */ }
}

/** ffprobe → { duration, width, height, fps, videoCodec, audioCodec, streams } */
export async function probe(file) {
  try {
    const { out } = await run(FFPROBE, [
      '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file,
    ]);
    const info = JSON.parse(out);
    const v = (info.streams || []).find((s) => s.codec_type === 'video');
    const a = (info.streams || []).find((s) => s.codec_type === 'audio');
    const [fn, fd] = String(v?.r_frame_rate || '0/1').split('/').map(Number);
    return {
      duration: Number(info.format?.duration || 0),
      size: Number(info.format?.size || 0),
      width: v?.width || 0,
      height: v?.height || 0,
      fps: fd ? Math.round((fn / fd) * 100) / 100 : 0,
      frames: Number(v?.nb_frames || 0) || null,
      videoCodec: v?.codec_name || null,
      audioCodec: a?.codec_name || null,
      streams: (info.streams || []).map((s) => s.codec_type),
    };
  } catch {
    return null;
  }
}

function escapeConcat(p) {
  return p.replace(/\\/g, '/').replace(/'/g, "'\\''");
}

/** Codifica un trozo [f0, f1) de fotogramas a un MP4 solo-video. */
async function renderChunk(opts) {
  const { appDir, out, f0, f1, fps, crf, preset, quality, batch, lite, software, chunkTimeoutMs } = opts;
  const tmpOut = out + '.tmp.mp4';
  try { fs.rmSync(tmpOut, { force: true }); } catch { /* ignore */ }
  const server = await serveDir(appDir);
  let browser = null;
  let ffmpeg = null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { ffmpeg?.kill('SIGKILL'); } catch { /* ignore */ }
    browser?.close().catch(() => {});
  }, chunkTimeoutMs);
  try {
    browser = await launchBrowser({ software });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.on('pageerror', (err) => console.error(`[${SCOPE}] page error:`, err.message));
    const url = `${server.baseUrl}/?render=1${lite ? '&lite=1' : ''}`;
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction('window.__renderReady === true || !!window.__bootError', null, { timeout: 180000 });
    const bootError = await page.evaluate(() => window.__bootError || null);
    if (bootError) throw new Error('Error de arranque de la app: ' + bootError);

    const args = [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0',
      '-an',
      '-c:v', 'libx264', '-preset', preset, '-crf', String(crf),
      '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.0',
      '-x264-params', `keyint=${Math.round(fps * 2)}:min-keyint=${fps}:scenecut=40`,
      '-video_track_timescale', '15360',
      '-movflags', '+faststart',
      tmpOut,
    ];
    ffmpeg = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let ffErr = '';
    ffmpeg.stderr.on('data', (d) => { ffErr += d.toString(); });
    ffmpeg.stdin.on('error', () => { /* se refleja en el cierre */ });
    const ffDone = new Promise((resolve, reject) => {
      ffmpeg.on('error', (e) => reject(new Error(`No se pudo iniciar FFmpeg (${FFMPEG}): ${e.message}`)));
      ffmpeg.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg terminó con código ${code}: ${ffErr.trim().slice(-900)}`));
      });
    });
    ffDone.catch(() => { /* se maneja abajo */ });

    const waitDrain = () => new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
    for (let f = f0; f < f1; f += batch) {
      if (timedOut) throw new Error('Tiempo de trozo agotado');
      if (ffmpeg.exitCode !== null) await ffDone; // propaga el error de FFmpeg
      const n = Math.min(batch, f1 - f);
      const frames = await page.evaluate(
        ({ t0, count, step, q }) => window.__render.captureFrames(t0, count, step, q),
        { t0: f / fps, count: n, step: 1 / fps, q: quality },
      );
      for (const dataUrl of frames) {
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg')) {
          throw new Error('captureFrames no devolvió un JPEG válido');
        }
        const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
        if (!ffmpeg.stdin.write(buf)) await waitDrain();
      }
    }
    ffmpeg.stdin.end();
    await ffDone;
    if (fileSize(tmpOut) < 20_000) throw new Error(`Trozo demasiado pequeño (${fileSize(tmpOut)} B)`);
    try { fs.rmSync(out, { force: true }); } catch { /* ignore */ }
    fs.renameSync(tmpOut, out);
  } catch (err) {
    try { ffmpeg?.kill('SIGKILL'); } catch { /* ignore */ }
    try { fs.rmSync(tmpOut, { force: true }); } catch { /* ignore */ }
    if (timedOut) throw new Error(`Trozo ${path.basename(out)} agotó el tiempo máximo (${Math.round(chunkTimeoutMs / 60000)} min)`);
    throw err;
  } finally {
    clearTimeout(timer);
    try { await browser?.close(); } catch { /* ignore */ }
    await server.close();
  }
}

/**
 * Renderiza (o reanuda) el video completo del episodio.
 * @param {object} opts
 */
export async function renderEpisode(opts) {
  const {
    episode, workDir, appDir, out,
    chunkSec = 25, fps = 30, crf = 19, preset = 'veryfast', quality = 0.9, batch = 2,
    lite = true, software = false, force = false, attempts = 3, maxSeconds = 0,
    chunkTimeoutMs = 30 * 60 * 1000, onChunk = null, echo = true,
  } = opts;
  const id = episode.id;
  const logFn = (...a) => log(SCOPE, `[${id}]`, ...a);
  const audioWav = opts.audioWav || [path.join(workDir, 'audio', 'final_mix.wav'), path.join(appDir, 'assets', 'final_mix.wav')].find((f) => fileSize(f) > 1_000_000);
  if (!audioWav) throw new Error('Falta final_mix.wav (ejecuta antes build_episode)');
  const songJson = readJson(path.join(appDir, 'assets', 'song.json'));
  const fullDuration = Number(songJson.duration);
  if (!(fullDuration > 10)) throw new Error('song.json sin duración válida');
  const totalSeconds = maxSeconds > 0 ? Math.min(fullDuration, Number(maxSeconds)) : fullDuration;
  const totalFrames = Math.max(1, Math.round(totalSeconds * fps));
  const chunkFrames = Math.max(1, Math.round(Number(chunkSec) * fps));
  const chunkDir = opts.chunkDir || path.join(workDir, 'chunks');
  ensureDir(chunkDir);
  ensureDir(path.dirname(out));

  // Plan de trozos
  const parts = [];
  for (let f0 = 0, idx = 0; f0 < totalFrames; f0 += chunkFrames, idx++) {
    const f1 = Math.min(totalFrames, f0 + chunkFrames);
    parts.push({ idx, f0, f1, file: path.join(chunkDir, `part_${String(idx).padStart(2, '0')}.mp4`) });
  }
  const statusFile = path.join(workDir, 'render_status.json');
  const startedAt = Date.now();
  const writeStatus = (extra = {}) => {
    try {
      writeJson(statusFile, {
        id, status: 'running', chunk: parts.filter((p) => p.done).length, chunks: parts.length,
        frames: totalFrames, fps, elapsedSec: Math.round((Date.now() - startedAt) / 1000), ...extra,
      });
    } catch { /* best-effort */ }
  };

  writeStatus({ status: 'starting' });
  logFn(`${totalSeconds.toFixed(1)}s · ${totalFrames} fotogramas @ ${fps} fps · ${parts.length} trozos de ${chunkSec}s · ${software ? 'software (SwiftShader)' : 'GPU'} · lite=${lite} crf=${crf} preset=${preset} batch=${batch}`);

  for (const part of parts) {
    const exists = fileSize(part.file) > 40_000;
    if (exists && !force) {
      part.done = true;
      logFn(`trozo ${part.idx + 1}/${parts.length} ya existe, se reutiliza (${fmtBytes(fileSize(part.file))})`);
      continue;
    }
    let lastErr = null;
    const t0 = Date.now();
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await renderChunk({
          appDir, out: part.file, f0: part.f0, f1: part.f1, fps, crf, preset, quality, batch, lite, software, chunkTimeoutMs,
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        logFn(`trozo ${part.idx + 1}/${parts.length} intento ${attempt}/${attempts} falló: ${err?.message || err}`);
        if (attempt < attempts) await sleep(2500 * attempt);
      }
    }
    if (lastErr) throw new Error(`No se pudo renderizar el trozo ${part.idx + 1}/${parts.length}: ${lastErr.message}`);
    part.done = true;
    const secs = (Date.now() - t0) / 1000;
    logFn(`trozo ${part.idx + 1}/${parts.length} listo (${((part.f1 - part.f0) / fps).toFixed(1)}s de video, ${(part.f1 - part.f0) / secs} fps, ${fmtBytes(fileSize(part.file))})`);
    writeStatus();
    if (onChunk) onChunk(part);
  }
  writeStatus({ status: 'muxing' });

  // Concatena sin recodificar
  const listFile = path.join(chunkDir, 'concat.txt');
  fs.writeFileSync(listFile, parts.map((p) => `file '${escapeConcat(p.file)}'`).join('\n') + '\n', 'utf8');
  const videoOnly = path.join(chunkDir, 'video_only.mp4');
  await run(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', videoOnly]);
  const vInfo = await probe(videoOnly);
  const vDur = vInfo?.duration || totalSeconds;
  if (vInfo && Math.abs(vDur - totalSeconds) > 0.75) {
    logFn(`Aviso: el video concatenado dura ${vDur.toFixed(2)}s (esperado ${totalSeconds.toFixed(2)}s)`);
  }

  // Mux con el audio master
  const tmpOut = out + '.tmp.mp4';
  try { fs.rmSync(tmpOut, { force: true }); } catch { /* ignore */ }
  await run(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', videoOnly,
    '-i', audioWav,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-t', String(totalSeconds),
    '-movflags', '+faststart',
    '-metadata', `title=${songJson.videoTitle || songJson.title || 'Lumi y Toto'}`,
    '-metadata', `comment=${songJson.title || ''}`,
    tmpOut,
  ]);
  const finalInfo = await probe(tmpOut);
  if (finalInfo) {
    if (!(finalInfo.duration > totalSeconds - 1.5) || finalInfo.duration > totalSeconds + 0.6) {
      throw new Error(`Duración final inesperada: ${finalInfo.duration}s (esperado ~${totalSeconds}s)`);
    }
    if (!finalInfo.streams.includes('video') || !finalInfo.streams.includes('audio')) {
      throw new Error(`El MP4 final no tiene video+audio: ${JSON.stringify(finalInfo.streams)}`);
    }
  }
  try { fs.rmSync(out, { force: true }); } catch { /* ignore */ }
  fs.renameSync(tmpOut, out);
  const seconds = Math.round((Date.now() - startedAt) / 100) / 10;
  const result = {
    id, out, bytes: fileSize(out), duration: totalSeconds, videoDuration: finalInfo?.duration ?? null,
    width: finalInfo?.width ?? 1280, height: finalInfo?.height ?? 720, fps: finalInfo?.fps ?? fps,
    frames: totalFrames, chunks: parts.length, seconds, lite, software, crf, preset,
    renderedAt: new Date().toISOString(),
  };
  writeStatus({ status: 'done', elapsedSec: seconds, out, bytes: result.bytes });
  writeJson(path.join(workDir, 'render.json'), result);
  logFn(`video listo: ${path.relative(ROOT, out)} · ${fmtDuration(finalInfo?.duration ?? totalSeconds)} · ${fmtBytes(result.bytes)} · ${seconds}s`);
  return result;
}

/* ----------------------------------- CLI ---------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  try {
    const catalog = loadCatalog();
    const id = args.id || args['episode-id'];
    const episode = findEpisode(catalog, id);
    if (!episode) throw new Error(`Episodio no encontrado: ${id || '(sin --id)'}`);
    const workDir = path.join(P.work, episode.id);
    const appDir = args.app ? path.resolve(String(args.app)) : path.join(workDir, 'app');
    const out = path.resolve(String(args.out || path.join(P.output, `${episode.id}.mp4`)));
    const res = await renderEpisode({
      episode, workDir, appDir, out,
      chunkSec: Number(args.chunk || 15),
      fps: Number(args.fps || 30),
      crf: Number(args.crf || 19),
      preset: String(args.preset || 'veryfast'),
      quality: Number(args.quality || 0.9),
      batch: Number(args.batch || process.env.RENDER_BATCH || 2),
      lite: flag(args, 'lite') || process.env.RENDER_LITE === '1',
      software: flag(args, 'software') || process.env.RENDER_SOFTWARE === '1',
      force: flag(args, 'force'),
      maxSeconds: Number(args['max-seconds'] || 0),
      attempts: Number(args.attempts || 3),
    });
    console.log(JSON.stringify({ ok: true, id: episode.id, out, bytes: res.bytes, duration: res.videoDuration, seconds: res.seconds }));
  } catch (err) {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  }
}
