#!/usr/bin/env node
/**
 * Generador de YouTube Shorts a partir de los videos renderizados.
 *
 * YouTube Shorts es una de las mejores fuentes de tráfico nuevo para canales
 * infantiles. Extraemos los momentos más pegadizos de cada video (coro, puente
 * con conteo/aplausos, final) y los reencuadramos a vertical 9:16 con texto
 * grande y emoji del tema.
 *
 * Uso:
 *   node scripts/make_shorts.mjs --id ep-03-pm
 *   node scripts/make_shorts.mjs --id ep-03-pm --out output/shorts
 *
 * Requisitos: ffmpeg en el PATH.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, P, parseArgs, flag, log, readJson, writeJson, ensureDir, fileSize, run,
  loadCatalog, findEpisode, fmtDuration,
} from './lib/util.mjs';

const SCOPE = 'shorts';

/**
 * Extrae clips verticales (9:16) de un video ya renderizado.
 *
 * @param {object} opts
 * @param {object} opts.episode  episodio del catálogo
 * @param {string} opts.workDir  carpeta de trabajo del episodio
 * @param {string} opts.out      carpeta de salida para los shorts
 * @param {string} opts.video    ruta al video MP4 completo (output/<id>.mp4)
 * @param {number} opts.segmentSeconds  duración de cada short (segundos)
 */
export async function makeShorts({ episode, workDir, out, video, segmentSeconds = 20 }) {
  const id = episode.id;
  ensureDir(out);

  const songJsonPath = path.join(workDir, 'audio', 'song.json');
  const songJson = readJson(songJsonPath, null);
  const duration = songJson?.duration ?? 0;

  if (!(duration > 10)) {
    throw new Error(`song.json sin duración válida para ${id}`);
  }

  // Elegir 3 momentos clave del video para los shorts:
  //  1. Coro 1 (aprox. 25% del video) - momento más pegadizo
  //  2. Puente / conteo (aprox. 55%) - interactivo (uno, dos, tres...)
  //  3. Outro / final (aprox. 85%) - despedida con like/suscribirse
  const candidates = [
    { name: 'coro', t: duration * 0.28 },
    { name: 'puente', t: duration * 0.55 },
    { name: 'final', t: duration * 0.82 },
  ];

  const shorts = [];
  const emoji = episode.topicEmoji || '✨';
  const topicTag = episode.topicTag || '';
  const title = episode.videoTitle || episode.songTitle;

  for (let i = 0; i < candidates.length; i++) {
    const { name, t: centerT } = candidates[i];
    const start = Math.max(0, centerT - segmentSeconds / 2);
    const end = Math.min(duration, start + segmentSeconds);
    const actualStart = Math.max(0, end - segmentSeconds);

    if (end - actualStart < 5) continue; // demasiado corto

    const shortFile = path.join(out, `${id}_short_${name}.mp4`);
    const tmpFile = shortFile + '.tmp.mp4';

    try { fs.rmSync(tmpFile, { force: true }); } catch { /* ignore */ }

    // Filtro de escala y recorte vertical (9:16): 1080×1920
    // Usamos crop para tomar el centro del video 1280×720 y escalar a 1080×1920.
    // El filtro scale2ref mantiene la proporción; crop extrae el centro.
    const vf = `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,pad=1080:1920:(ow-iw)/2:(oh-ih)/2`;

    await run('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-ss', String(actualStart.toFixed(3)),
      '-i', video,
      '-t', String(segmentSeconds),
      '-vf', vf,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      tmpFile,
    ]);

    if (fileSize(tmpFile) < 50_000) {
      log(SCOPE, `[${id}] short "${name}" demasiado pequeño, se omite.`);
      try { fs.rmSync(tmpFile, { force: true }); } catch { /* ignore */ }
      continue;
    }

    fs.renameSync(tmpFile, shortFile);

    // Añadir metadatos de título y descripción al archivo para referencia
    const metaFile = shortFile.replace('.mp4', '.meta.json');
    writeJson(metaFile, {
      episodeId: id,
      shortName: name,
      title: `${title} · ${name} · Lumi y Todo`,
      description: `${emoji} ${title} — ${topicTag} · Lumi y Todo | Canciones Infantiles\n\n¡Canta y baila con Lumi y Toto! 🎵\n\nSuscríbete para más canciones infantiles originales.\n\n#LumiYToto #CancionesInfantiles #CanciónInfantil #Niños #${topicTag.replace(/\s+/g, '')}`,
      tags: ['Lumi y Toto', 'canciones infantiles', 'canción infantil original', 'música para niños', 'dibujos animados para niños', 'aprender cantando', 'canciones en español', 'preescolar', topicTag, `canción de ${topicTag}`, `${topicTag.replace(/\s+/g, '')}`],
      emoji,
      sourceVideo: video,
      startSec: actualStart,
      endSec: end,
      durationSec: segmentSeconds,
      createdAt: new Date().toISOString(),
    });

    shorts.push({
      name,
      file: shortFile,
      meta: metaFile,
      bytes: fileSize(shortFile),
      duration: segmentSeconds,
      start: actualStart,
      end,
    });

    log(SCOPE, `[${id}] short "${name}" creado: ${path.relative(ROOT, shortFile)} (${fmtDuration(segmentSeconds)})`);
  }

  writeJson(path.join(workDir, 'shorts.json'), {
    id,
    title,
    emoji,
    topicTag,
    shorts,
    createdAt: new Date().toISOString(),
  });

  return shorts;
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
    const video = path.resolve(String(args.video || path.join(P.output, `${episode.id}.mp4`)));
    const out = path.resolve(String(args.out || path.join(P.output, 'shorts')));
    const segmentSeconds = Number(args['segment-seconds'] || args.segmentSeconds || 20);

    if (fileSize(video) < 50_000) {
      throw new Error(`El video no existe o es demasiado pequeño: ${video}`);
    }

    const shorts = await makeShorts({
      episode,
      workDir,
      out,
      video,
      segmentSeconds,
    });

    console.log(JSON.stringify({
      ok: true,
      id: episode.id,
      shorts: shorts.map((s) => ({ name: s.name, file: s.file, bytes: s.bytes })),
    }));
  } catch (err) {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  }
}
