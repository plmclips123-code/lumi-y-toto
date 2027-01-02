#!/usr/bin/env node
/**
 * Construye un episodio completo listo para renderizar:
 *   1. Canción con BlueMetal (o reutiliza / copia offline)  → work/<id>/song_raw.wav
 *   2. Mezcla y master con IA local: align_lyrics.py + build_audio.py
 *      → work/<id>/audio/{final_mix.wav, final_mix.mp3, song.json, audio_report.json}
 *   3. Publica los assets del episodio en public/assets/ y compila la app con Vite
 *      → work/<id>/app/  (index.html + thumbnail.html + assets)
 *
 * Uso:
 *   node scripts/build_episode.mjs --id ep-01-am [--offline --song-file <wav>]
 *                                  [--force-song] [--model small] [--no-whisper]
 *   node scripts/build_episode.mjs --episode work/ep-01-am/episode.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, P, parseArgs, flag, log, readJson, writeJson, ensureDir, fileSize, run, pythonBin,
  loadCatalog, findEpisode, fmtBytes,
} from './lib/util.mjs';
import { generateSong, buildLyrics } from './generate_song.mjs';

const SCOPE = 'build';

/** Metadatos para la página de miniaturas (thumbnail.html). */
export function buildThumbMeta(episode) {
  const th = episode.thumbnail ?? {};
  return {
    id: episode.id,
    title: episode.songTitle,
    eyebrow: th.eyebrow || 'CANCIÓN INFANTIL ORIGINAL',
    seed: episode.seed,
    topic: episode.topic ?? '',
    topicTag: episode.topicTag ?? '',
    topicEmoji: episode.topicEmoji ?? '',
    theme: { ...(episode.palette ?? {}), decor: episode.decor, mood: episode.mood },
    thumbnail: th,
  };
}

/** Compila la app (index.html + thumbnail.html) a `outDir` usando Vite. */
export async function buildApp(outDir) {
  const { build } = await import('vite');
  await build({
    root: ROOT,
    configFile: false,
    base: './',
    publicDir: 'public',
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2022',
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        input: {
          main: path.join(ROOT, 'index.html'),
          thumbnail: path.join(ROOT, 'thumbnail.html'),
        },
      },
    },
  });
  if (!fs.existsSync(path.join(outDir, 'index.html'))) throw new Error(`Vite no generó ${outDir}/index.html`);
  return outDir;
}

function copyFile(src, dst) {
  ensureDir(path.dirname(dst));
  fs.copyFileSync(src, dst);
}

/** Publica los assets del episodio en public/assets y compila la app en work/<id>/app. */
export async function publishAndBuild(episode, workDir) {
  const audioDir = path.join(workDir, 'audio');
  const assetsDir = P.publicAssets;
  ensureDir(assetsDir);
  const files = {
    song: path.join(audioDir, 'song.json'),
    wav: path.join(audioDir, 'final_mix.wav'),
    mp3: path.join(audioDir, 'final_mix.mp3'),
  };
  for (const [k, f] of Object.entries(files)) {
    if (fileSize(f) < 10_000) throw new Error(`Falta o está vacío el archivo de audio "${k}": ${f}`);
  }
  copyFile(files.song, path.join(assetsDir, 'song.json'));
  copyFile(files.wav, path.join(assetsDir, 'final_mix.wav'));
  copyFile(files.mp3, path.join(assetsDir, 'final_mix.mp3'));
  writeJson(path.join(assetsDir, 'episode.json'), episode);
  writeJson(path.join(assetsDir, 'thumb.json'), buildThumbMeta(episode));

  const appDir = path.join(workDir, 'app');
  await buildApp(appDir);
  for (const f of ['index.html', 'thumbnail.html', 'assets/song.json', 'assets/thumb.json', 'assets/final_mix.wav', 'assets/final_mix.mp3']) {
    if (!fs.existsSync(path.join(appDir, f))) throw new Error(`La app compilada no contiene ${f}`);
  }
  return { appDir, assetsDir, files };
}

/**
 * Construye el episodio: canción → audio → app.
 * @param {object} opts { episode, catalog, workDir, offline, songFile, forceSong, model, noWhisper, skipSong, log }
 */
export async function buildEpisode(opts) {
  const { episode, catalog, workDir } = opts;
  const id = episode.id;
  ensureDir(workDir);

  // Ficha del episodio en su carpeta de trabajo (con stylePrompt para la canción).
  writeJson(path.join(workDir, 'episode.json'), {
    ...episode,
    stylePrompt: episode.stylePrompt || catalog?.stylePrompt,
    builtAt: new Date().toISOString(),
  });

  // 1) Canción bruta
  let songMeta;
  if (opts.skipSong) {
    songMeta = readJson(path.join(workDir, 'song_meta.json'), { provider: 'none', costUsd: 0 });
    if (fileSize(path.join(workDir, 'song_raw.wav')) < 100_000) throw new Error('--skip-song pero no existe work/<id>/song_raw.wav');
    log(SCOPE, `[${id}] canción: se reutiliza work/${id}/song_raw.wav (${songMeta.provider || '?'})`);
  } else {
    songMeta = await generateSong({
      episode,
      workDir,
      catalog,
      offline: !!opts.offline,
      songFile: opts.songFile || '',
      force: !!opts.forceSong,
      timeoutMs: opts.timeoutMs,
      pollMs: opts.pollMs,
    });
  }

  // 2) Mezcla + alineación + master
  const audioDir = path.join(workDir, 'audio');
  const pyArgs = [
    '-X', 'utf8', P.audioScript,
    '--episode', path.join(workDir, 'episode.json'),
    '--song', path.join(workDir, 'song_raw.wav'),
    '--out', audioDir,
    '--voice-dir', P.voice,
  ];
  if (opts.noWhisper) pyArgs.push('--no-whisper');
  else pyArgs.push('--model', String(opts.model || process.env.WHISPER_MODEL || 'small'));
  log(SCOPE, `[${id}] mezclando audio (${path.basename(P.audioScript)})…`);
  const t0 = Date.now();
  await run(pythonBin(), pyArgs, { cwd: ROOT, echo: opts.echo ?? true, timeoutMs: Number(process.env.AUDIO_TIMEOUT_MS || 25 * 60 * 1000) });
  log(SCOPE, `[${id}] audio listo en ${Math.round((Date.now() - t0) / 1000)}s`);

  const songJson = readJson(path.join(audioDir, 'song.json'));
  const report = readJson(path.join(audioDir, 'audio_report.json'), {});
  if (!songJson?.duration || !Array.isArray(songJson.lines) || !songJson.lines.length) {
    throw new Error('song.json inválido tras la mezcla (falta duration o lines)');
  }
  for (const [name, min] of [['final_mix.wav', 1_000_000], ['final_mix.mp3', 200_000]]) {
    const f = path.join(audioDir, name);
    if (fileSize(f) < min) throw new Error(`Salida de audio inválida: ${f} (${fileSize(f)} B)`);
  }

  // 3) Assets públicos + app compilada
  const { appDir } = await publishAndBuild(episode, workDir);

  const build = {
    id,
    builtAt: new Date().toISOString(),
    workDir,
    appDir,
    audioDir,
    song: {
      provider: songMeta.provider || 'unknown',
      generationId: songMeta.generationId || null,
      costUsd: Number(songMeta.costUsd || 0),
      reused: !!songMeta.reused,
    },
    meta: {
      duration: songJson.duration,
      bpm: songJson.bpm,
      title: songJson.title,
      videoTitle: songJson.videoTitle,
    },
    alignment: songJson.alignment || report.alignment || null,
    files: {
      app: path.relative(ROOT, path.join(appDir, 'index.html')),
      video: `audio/final_mix.wav (${fmtBytes(fileSize(path.join(audioDir, 'final_mix.wav')))})`,
    },
    episode: {
      id,
      date: episode.date,
      slot: episode.slot,
      songTitle: episode.songTitle,
      videoTitle: episode.videoTitle,
      seed: episode.seed,
    },
  };
  writeJson(path.join(workDir, 'build.json'), build);
  log(SCOPE, `[${id}] episodio construido: duración ${songJson.duration.toFixed(2)}s · ${songJson.bpm} BPM · app en ${path.relative(ROOT, appDir)}`);
  return build;
}

/* ----------------------------------- CLI ---------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  try {
    const catalog = loadCatalog();
    const id = args.id || args['episode-id'] || (args.episode ? path.basename(path.dirname(path.resolve(String(args.episode)))) : '');
    const episode = findEpisode(catalog, id);
    if (!episode) throw new Error(`Episodio no encontrado en el catálogo: ${id || '(sin --id)'}`);
    const build = await buildEpisode({
      episode,
      catalog,
      workDir: path.join(P.work, episode.id),
      offline: flag(args, 'offline'),
      songFile: String(args['song-file'] || process.env.OFFLINE_SONG_FILE || ''),
      forceSong: flag(args, 'force-song'),
      skipSong: flag(args, 'skip-song'),
      noWhisper: flag(args, 'no-whisper'),
      model: args.model,
      echo: !flag(args, 'quiet'),
    });
    console.log(JSON.stringify({ ok: true, id: episode.id, appDir: build.appDir, duration: build.meta.duration, bpm: build.meta.bpm }));
  } catch (err) {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  }
}
