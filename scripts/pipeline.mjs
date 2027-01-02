#!/usr/bin/env node
/**
 * Pipeline completo de un episodio (lo que ejecuta GitHub Actions 2 veces al día):
 *
 *   catálogo → canción (BlueMetal) → audio/master (Python) → app Vite →
 *   miniatura JPEG → video MP4 por trozos → subida a YouTube (privado por
 *   defecto) → miniatura en YouTube → correo de aviso → estado publicado.
 *
 * El estado (state/published.json) se guarda en cuanto YouTube devuelve el
 * videoId, antes de miniatura/correo: si algo falla después, el video no se
 * vuelve a subir (no hay duplicados) y el correo queda pendiente para el
 * siguiente intento. Un fallo en la subida NO marca el episodio como publicado
 * (el workflow falla en rojo y el episodio se reintenta en la próxima pasada).
 *
 * Uso:
 *   node scripts/pipeline.mjs [--count 1] [--episode-id ep-01-am] [--dry-run]
 *        [--offline --song-file <wav>] [--lite] [--software] [--force-render]
 *        [--skip-render] [--skip-email] [--chunk 15] [--crf 19] [--preset veryfast]
 *        [--max-seconds N] [--no-whisper] [--model small] [--short-segment-seconds 20]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  P, parseArgs, flag, log, readJson, writeJson, loadCatalog, findEpisode, loadState, saveState, recalcTotals, isPublished,
  selectEpisodes, appendStepSummary, fmtBytes, fmtDuration, fileSize, ensureDir, sleep,
} from './lib/util.mjs';
import { buildEpisode } from './build_episode.mjs';
import { renderThumbnail } from './render_thumbnail.mjs';
import { renderEpisode } from './render_episode.mjs';
import { makeShorts } from './make_shorts.mjs';
import { uploadVideo, setThumbnail, resolvePrivacyStatus, sanitizeMetadata } from './upload_youtube.mjs';
import { sendUploadEmail, emailConfig } from './notify.mjs';

const SCOPE = 'pipeline';

function jobLog(workDir, line) {
  try {
    ensureDir(workDir);
    fs.appendFileSync(path.join(workDir, 'pipeline.log'), `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch { /* ignore */ }
}

function shortErr(err) {
  return String(err?.message || err).replace(/\s+/g, ' ').slice(0, 500);
}

/** Reintenta los correos pendientes de ejecuciones anteriores. */
export async function retryPendingEmails({ catalog, state, dryRun = false }) {
  const out = [];
  if (dryRun || !state.pendingEmails.length) return out;
  const cfg = emailConfig();
  for (const id of [...state.pendingEmails]) {
    const episode = findEpisode(catalog, id);
    const rec = state.episodes[id];
    if (!episode || !rec || !rec.videoId) {
      state.pendingEmails = state.pendingEmails.filter((x) => x !== id);
      continue;
    }
    if (rec.emailedAt) {
      state.pendingEmails = state.pendingEmails.filter((x) => x !== id);
      continue;
    }
    if (cfg.missing.length) break; // sin configuración de correo: se deja todo pendiente
    const workDir = path.join(P.work, id);
    const build = readJson(path.join(workDir, 'build.json'), null) || {
      meta: { duration: rec.duration || null, bpm: null },
      song: { provider: rec.songProvider || null, costUsd: rec.costUsd ?? null },
    };
    const res = await sendUploadEmail({
      episode,
      upload: { videoId: rec.videoId, url: rec.url, title: rec.title, privacyStatus: rec.privacyStatus, thumbnailSet: rec.thumbnailSet },
      build,
      workDir: fileSize(path.join(workDir, 'thumbnail.jpg')) > 1000 ? workDir : '',
    });
    if (res.ok) {
      rec.emailedAt = new Date().toISOString();
      rec.emailStatus = 'sent';
      rec.emailError = null;
      state.pendingEmails = state.pendingEmails.filter((x) => x !== id);
      saveState(state);
      out.push({ id, ok: true });
    } else if (res.skipped) {
      break;
    } else {
      rec.emailStatus = 'pending_retry';
      rec.emailError = res.error || 'error desconocido';
      rec.emailAttempts = (rec.emailAttempts || 0) + 1;
      saveState(state);
      out.push({ id, ok: false, error: rec.emailError });
    }
  }
  return out;
}

/**
 * Ejecuta el pipeline.
 * @param {object} opts
 */
export async function runPipeline(opts = {}) {
  const dryRun = !!opts.dryRun;
  const lite = opts.lite ?? false;
  const software = !!opts.software;
  const count = Math.max(1, Number(opts.count ?? 1) || 1);
  const episodeId = String(opts.episodeId || '').trim();
  const offline = !!opts.offline;
  const skipRender = !!opts.skipRender;
  const skipEmail = !!opts.skipEmail;
  const noThumb = !!opts.noThumbnail;
  const privacyStatus = resolvePrivacyStatus(opts.privacy || '');
  const startedAt = Date.now();

  const catalog = loadCatalog();
  const state = loadState();
  const selected = selectEpisodes(catalog, state, { count, episodeId });
  log(SCOPE, `Inicio ${new Date().toISOString()} · ${dryRun ? 'DRY-RUN (no sube ni modifica estado) · ' : ''}${offline ? 'offline · ' : ''}privacidad=${privacyStatus} · lite=${lite} software=${software}`);
  log(SCOPE, `Episodios seleccionados: ${selected.length ? selected.map((e) => e.id).join(', ') : '(ninguno)'}`);

  const results = [];
  const pendingRetry = [];
  let fatal = null;

  try {
    // 1) Correos pendientes de ejecuciones anteriores
    if (!dryRun && !skipEmail) {
      const retried = await retryPendingEmails({ catalog, state, dryRun });
      pendingRetry.push(...retried);
      if (retried.length) log(SCOPE, `Correos pendientes reintentados: ${retried.map((r) => `${r.id}:${r.ok ? 'ok' : 'fallo'}`).join(', ')}`);
    }

    // 2) Episodios seleccionados
    for (const episode of selected) {
      const id = episode.id;
      const workDir = path.join(P.work, id);
      ensureDir(workDir);
      const outJpg = path.join(P.output, `${id}.jpg`);
      const outMp4 = path.join(P.output, `${id}.mp4`);
      const t0 = Date.now();
      const result = { id, date: episode.date, slot: episode.slot, title: episode.videoTitle, dryRun, status: 'running' };

      if (isPublished(state, id) && !opts.forceUpload) {
        log(SCOPE, `[${id}] ya publicado (${state.episodes[id].videoId}); se omite.`);
        results.push({ ...result, status: 'skipped', reason: 'already_published', videoId: state.episodes[id].videoId });
        continue;
      }

      jobLog(workDir, `start dryRun=${dryRun} offline=${offline} privacy=${privacyStatus}`);
      try {
        // 2.1 Construir: canción + audio + app
        log(SCOPE, `[${id}] 1/5 construyendo episodio (${episode.songTitle})…`);
        const build = await buildEpisode({
          episode, catalog, workDir,
          offline, songFile: opts.songFile || '', forceSong: !!opts.forceSong,
          noWhisper: !!opts.noWhisper, model: opts.model, echo: true,
        });
        result.duration = build.meta.duration;
        result.bpm = build.meta.bpm;
        result.songProvider = build.song.provider;
        result.costUsd = build.song.costUsd;
        jobLog(workDir, `build ok duration=${build.meta.duration} provider=${build.song.provider} cost=${build.song.costUsd}`);

        // 2.2 Miniatura
        log(SCOPE, `[${id}] 2/5 miniatura…`);
        const thumb = await renderThumbnail({ episode, appDir: build.appDir, out: outJpg, lite, software });
        try { fs.copyFileSync(outJpg, path.join(workDir, 'thumbnail.jpg')); } catch { /* el correo se envía sin adjunto */ }
        writeJson(path.join(workDir, 'thumbnail.json'), { ...thumb, out: outJpg, renderedAt: new Date().toISOString() });
        result.thumbnailBytes = thumb.bytes;

        // 2.3 Video
        if (skipRender) {
          log(SCOPE, `[${id}] 3/5 render y subida omitidos (--skip-render).`);
          result.renderSkipped = true;
          result.status = 'built';
          result.totalSeconds = Math.round((Date.now() - t0) / 100) / 10;
          results.push(result);
          jobLog(workDir, 'skip-render ok');
          continue;
        } else {
          log(SCOPE, `[${id}] 3/5 renderizando video por trozos…`);
          const r = await renderEpisode({
            episode, workDir, appDir: build.appDir, out: outMp4,
            chunkSec: Number(opts.chunkSec || 15), fps: Number(opts.fps || 30), crf: Number(opts.crf || 19),
            preset: String(opts.preset || 'veryfast'), batch: Number(opts.batch || process.env.RENDER_BATCH || 2),
            lite, software, force: !!opts.forceRender, maxSeconds: Number(opts.maxSeconds || 0),
          });
          result.videoBytes = r.bytes;
          result.videoDuration = r.videoDuration || r.duration;
          result.renderSeconds = r.seconds;
          jobLog(workDir, `render ok bytes=${r.bytes} seconds=${r.seconds}`);

        // 2.4 Generar YouTube Shorts (clips verticales para tráfico nuevo)
        log(SCOPE, `[${id}] 4/5 generando YouTube Shorts…`);
        try {
          const shorts = await makeShorts({
            episode,
            workDir,
            out: path.join(P.output, 'shorts'),
            video: outMp4,
            segmentSeconds: Number(opts.shortSegmentSeconds || 20),
          });
          result.shorts = shorts;
          result.shortCount = shorts.length;
          jobLog(workDir, `shorts ok: ${shorts.length} generados`);
        } catch (err) {
          log(SCOPE, `[${id}] aviso: no se pudieron generar shorts (${err?.message || err}). Continuando sin shorts.`);
          result.shorts = [];
          result.shortCount = 0;
        }

        // 2.5 Subida a YouTube
        const metaCheck = sanitizeMetadata({ title: episode.videoTitle, description: episode.description, tags: episode.tags });
        result.title = metaCheck.title;
        log(SCOPE, `[${id}] 5/5 subiendo a YouTube (privacidad=${privacyStatus}${dryRun ? ', dry-run' : ''})…`);
        const up = await uploadVideo({
          file: outMp4, title: episode.videoTitle, description: episode.description, tags: episode.tags,
          privacyStatus, dryRun,
        });
        if (dryRun) {
          result.status = 'dry-run';
          result.videoId = null;
          result.privacyStatus = privacyStatus;
          result.totalSeconds = Math.round((Date.now() - t0) / 100) / 10;
          log(SCOPE, `[${id}] dry-run completo: no se subió ni se modificó el estado (${result.totalSeconds}s).`);
          results.push(result);
          jobLog(workDir, `dry-run ok`);
          continue;
        }

        // 2.5 Estado: publicación confirmada (antes de miniatura/correo)
        const now = new Date().toISOString();
        const prev = state.episodes[id] || {};
        state.episodes[id] = {
          status: 'published',
          publishedAt: up.uploadedAt || now,
          uploadedAt: now,
          videoId: up.videoId,
          url: up.url,
          schedule: { date: episode.date, slot: episode.slot, slotLabel: episode.slotLabel, slotCron: episode.slotCron },
          privacyStatus: up.privacyStatus,
          thumbnailSet: false,
          thumbnailError: null,
          title: up.title,
          duration: build.meta.duration,
          bpm: build.meta.bpm,
          songTitle: episode.songTitle,
          songProvider: build.song.provider,
          generationId: build.song.generationId || null,
          costUsd: build.song.costUsd,
          emailedAt: null,
          emailStatus: 'pending',
          emailAttempts: prev.emailAttempts || 0,
          attempts: (prev.attempts || 0) + 1,
          error: null,
        };
        if (!state.pendingEmails.includes(id)) state.pendingEmails.push(id);
        saveState(state);
        jobLog(workDir, `upload ok videoId=${up.videoId} privacy=${up.privacyStatus}`);

        // 2.6 Miniatura personalizada en YouTube (best-effort)
        let thumbRes = { ok: false, error: 'omitida' };
        if (!noThumb) {
          log(SCOPE, `[${id}] aplicando miniatura personalizada en YouTube…`);
          thumbRes = await setThumbnail(up.videoId, outJpg);
        }
        state.episodes[id].thumbnailSet = !!thumbRes.ok;
        state.episodes[id].thumbnailError = thumbRes.ok ? null : (thumbRes.error || null);
        saveState(state);

        // 2.7 Correo de aviso
        let mailRes = { ok: false, skipped: true, reason: skipEmail ? 'skip_email' : 'not_sent' };
        if (!skipEmail) {
          log(SCOPE, `[${id}] enviando correo de aviso…`);
          mailRes = await sendUploadEmail({
            episode,
            upload: { videoId: up.videoId, url: up.url, title: up.title, privacyStatus: up.privacyStatus, thumbnailSet: !!thumbRes.ok },
            build, workDir,
          });
          if (mailRes.ok) {
            state.episodes[id].emailedAt = new Date().toISOString();
            state.episodes[id].emailStatus = 'sent';
            state.episodes[id].emailError = null;
            state.pendingEmails = state.pendingEmails.filter((x) => x !== id);
          } else if (mailRes.skipped) {
            state.episodes[id].emailStatus = 'waiting_config';
            state.episodes[id].emailNote = `faltan: ${(mailRes.missing || [mailRes.reason]).join(', ')}`;
          } else {
            state.episodes[id].emailStatus = 'pending_retry';
            state.episodes[id].emailError = String(mailRes.error || '').slice(0, 400);
            state.episodes[id].emailAttempts = (state.episodes[id].emailAttempts || 0) + 1;
          }
          saveState(state);
        }
        writeJson(path.join(workDir, 'upload.json'), { ...up, thumbnail: thumbRes, email: mailRes });
        jobLog(workDir, `thumbnail ok=${!!thumbRes.ok} email=${mailRes.ok ? 'sent' : mailRes.skipped ? 'skipped:' + mailRes.reason : 'failed'}`);

        Object.assign(result, {
          status: 'published',
          videoId: up.videoId,
          url: up.url,
          privacyStatus: up.privacyStatus,
          thumbnailSet: !!thumbRes.ok,
          thumbnailError: thumbRes.ok ? null : (thumbRes.error || null),
          email: mailRes.ok ? 'sent' : mailRes.skipped ? `skipped (${(mailRes.missing || [mailRes.reason]).join(', ')})` : 'failed (se reintentará)',
          emailOk: !!mailRes.ok,
          totalSeconds: Math.round((Date.now() - t0) / 100) / 10,
        });
        log(SCOPE, `[${id}] ✓ publicado: ${up.url} · miniatura=${thumbRes.ok ? 'sí' : 'no'} · correo=${result.email} · ${result.totalSeconds}s`);
        results.push(result);
      } // cierre del else (skipRender)
    } catch (err) {
        const msg = shortErr(err);
        jobLog(workDir, `ERROR: ${msg}`);
        result.status = 'failed';
        result.error = msg;
        result.totalSeconds = Math.round((Date.now() - t0) / 100) / 10;
        results.push(result);
        if (!dryRun && !isPublished(state, id)) {
          const prev = state.episodes[id] || {};
          state.episodes[id] = {
            ...prev, status: 'failed', failedAt: new Date().toISOString(), error: msg, attempts: (prev.attempts || 0) + 1,
          };
          saveState(state);
        }
        fatal = err;
        log(SCOPE, `[${id}] ✗ falló: ${msg}`);
        // no romper el pipeline: seguir con el siguiente episodio
      }
    }
  } finally {
    const summary = {
      at: new Date().toISOString(),
      dryRun, offline, privacyStatus, lite, software,
      selected: selected.map((e) => e.id),
      results,
      pendingRetry,
      pendingEmails: state.pendingEmails,
      totals: state.totals,
      seconds: Math.round((Date.now() - startedAt) / 100) / 10,
      error: fatal ? shortErr(fatal) : null,
    };
    if (!dryRun) {
      state.lastRun = { at: summary.at, dryRun, selected: summary.selected, results: results.map((r) => ({ id: r.id, status: r.status, videoId: r.videoId || null, error: r.error || null })), seconds: summary.seconds };
      try { saveState(state); summary.totals = state.totals; summary.pendingEmails = state.pendingEmails; } catch (e) { log(SCOPE, 'No se pudo guardar el estado final:', e?.message || e); }
    }
    try { writeJson(path.join(P.work, 'summary.json'), summary); } catch { /* ignore */ }

    // Resumen legible para GitHub Actions
    const md = [];
    md.push(`## ${dryRun ? '🧪 Simulación (dry-run)' : '📺 Pipeline Lumi y Toto'} — ${summary.at}`);
    md.push('');
    md.push(`Privacidad: \`${privacyStatus}\` · modo: ${lite ? 'lite' : 'estándar'}${software ? ' + software' : ''}${offline ? ' + offline' : ''} · duración: ${fmtDuration(summary.seconds)}`);
    md.push('');
    const cell = (v) => String(v ?? '—').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '—';
    if (results.length) {
      md.push('| Episodio | Fecha | Estado | Video | Miniatura | Shorts | Correo | Duración | Coste canción |');
      md.push('|---|---|---|---|---|---|---|---|---|');
      for (const r of results) {
        const icon = r.status === 'published' ? '✅' : r.status === 'dry-run' ? '🧪' : r.status === 'failed' ? '❌' : '⏭️';
        const vid = r.videoId ? (r.url ? `[${r.videoId}](${r.url})` : r.videoId) : '—';
        const th = r.status === 'published' ? (r.thumbnailSet ? 'sí' : `no${r.thumbnailError ? ' (' + String(r.thumbnailError).slice(0, 60) + ')' : ''}`) : (r.thumbnailBytes ? `${fmtBytes(r.thumbnailBytes)}` : '—');
        const sh = r.shortCount > 0 ? `${r.shortCount} shorts` : '—';
        md.push(`| ${icon} ${cell(r.id)} — ${cell(String(r.title || '').slice(0, 80))} | ${cell(`${r.date || ''} ${r.slot || ''}`)} | ${cell(r.status)} | ${cell(vid)} | ${cell(th)} | ${cell(sh)} | ${cell(r.email || '—')} | ${cell(r.videoDuration ? fmtDuration(r.videoDuration) : r.duration ? fmtDuration(r.duration) : '—')} | ${cell(r.costUsd != null ? '$' + Number(r.costUsd).toFixed(3) : '—')} |`);
      }
      md.push('');
    } else {
      md.push('_No había episodios pendientes por publicar (todos los seleccionados ya estaban publicados)._');
      md.push('');
    }
    const failed = results.filter((r) => r.status === 'failed');
    for (const f of failed) md.push(`> ❌ **${f.id}**: ${f.error}`);
    if (pendingRetry.length) md.push(`Correos pendientes reintentados: ${pendingRetry.map((x) => `${x.id} ${x.ok ? '✅' : '❌'}`).join(', ')}`);
    md.push('');
    md.push(`Totales acumulados: ${state.totals.songs} canciones · $${Number(state.totals.costUsd).toFixed(3)} USD · correos pendientes: ${state.pendingEmails.length}`);
    if (fatal) md.push('', `**Error:** ${shortErr(fatal)}`);
    appendStepSummary(md.join('\n') + '\n');
    console.log(md.join('\n'));
  }

  // Solo lanzar error si NINGÚN episodio se publicó (para que el workflow falle y se vea claro)
  const publishedCount = results.filter((r) => r.status === 'published').length;
  if (fatal && publishedCount === 0) throw fatal;
  return results;
}

/* ----------------------------------- CLI ---------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  const opts = {
    count: Number(args.count || 1),
    episodeId: args['episode-id'] || args.episodeId || '',
    dryRun: flag(args, 'dry-run'),
    offline: flag(args, 'offline'),
    songFile: String(args['song-file'] || process.env.OFFLINE_SONG_FILE || ''),
    lite: flag(args, 'lite') || process.env.RENDER_LITE === '1',
    software: flag(args, 'software') || process.env.RENDER_SOFTWARE === '1',
    forceRender: flag(args, 'force-render'),
    forceSong: flag(args, 'force-song'),
    forceUpload: flag(args, 'force-upload'),
    skipRender: flag(args, 'skip-render'),
    skipEmail: flag(args, 'skip-email'),
    noThumbnail: flag(args, 'no-thumbnail'),
    privacy: args.privacy ? String(args.privacy) : '',
    chunkSec: args.chunk,
    crf: args.crf,
    preset: args.preset,
    batch: args.batch,
    maxSeconds: args['max-seconds'],
    noWhisper: flag(args, 'no-whisper'),
    model: args.model,
    shortSegmentSeconds: args['short-segment-seconds'],
  };
  runPipeline(opts).then((results) => {
    const failed = results.filter((r) => r.status === 'failed').length;
    console.log(JSON.stringify({ ok: failed === 0, results: results.map((r) => ({ id: r.id, status: r.status, videoId: r.videoId || null })) }));
    process.exit(0);
  }).catch((err) => {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  });
}
