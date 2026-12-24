#!/usr/bin/env node
/**
 * Aviso por correo (Gmail SMTP con contraseña de aplicación) de cada video
 * publicado en el canal. Un correo por video subido.
 *
 * Variables de entorno:
 *   GMAIL_USER          cuenta de Gmail que envía (p. ej. canal.lumiytoto@gmail.com)
 *   GMAIL_APP_PASSWORD  contraseña de aplicación de 16 caracteres (NO la normal)
 *   MAIL_TO             destinatario (opcional; por defecto el propio GMAIL_USER)
 *
 * Si faltan variables, el envío se omite sin romper el pipeline (non-fatal).
 * Si el envío falla por red/SMTP, el aviso queda en state.pendingEmails y se
 * reintenta en la siguiente ejecución.
 *
 * Uso: node scripts/notify.mjs --id ep-01-am [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  P, parseArgs, flag, log, readJson, fileSize, withRetry, loadCatalog, findEpisode, fmtDuration, loadState,
} from './lib/util.mjs';

const SCOPE = 'mail';
const CHANNEL_URL = 'https://www.youtube.com/@LumiyToto';
const STUDIO_URL = 'https://studio.youtube.com/channel/UC/videos/upload';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function emailConfig() {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  const to = (process.env.MAIL_TO || user).trim();
  const missing = [];
  if (!user) missing.push('GMAIL_USER');
  if (!pass) missing.push('GMAIL_APP_PASSWORD');
  if (!to) missing.push('MAIL_TO');
  return { user, pass, to, missing };
}

function buildEmail({ episode, upload, build = {}, workDir = '' }) {
  const title = upload.title || episode.videoTitle;
  const url = upload.url || (upload.videoId ? `https://www.youtube.com/watch?v=${upload.videoId}` : '');
  const accent = episode.palette?.accent || '#ff6f91';
  const privacyLabel = { private: 'Privado (solo tú)', unlisted: 'Oculto (con enlace)', public: 'Público' }[upload.privacyStatus] || upload.privacyStatus || '?';
  const schedule = `${episode.date} · ${episode.slotLabel || episode.slot} (${episode.slotCron || 'cron diario'})`;
  const duration = build?.meta?.duration ? fmtDuration(build.meta.duration) : '—';
  const bpm = build?.meta?.bpm || '—';
  const provider = build?.song?.provider || '—';
  const cost = build?.song?.costUsd != null ? `$${Number(build.song.costUsd).toFixed(3)}` : '—';
  const thumbFile = workDir ? path.join(workDir, 'thumbnail.jpg') : '';
  const hasThumb = thumbFile && fileSize(thumbFile) > 10_000 && fileSize(thumbFile) < 8 * 1024 * 1024;
  const thumb2 = workDir ? path.join(workDir, 'thumbnail.jpg') : '';

  const subject = `🎬 Video publicado: ${title}`;
  const lines = [
    '¡Nuevo video publicado en el canal de Lumi y Toto!',
    '',
    `Título: ${title}`,
    `Enlace: ${url || '(sin enlace: modo de prueba)'}`,
    `ID del video: ${upload.videoId || '(ninguno)'}`,
    `Privacidad: ${privacyLabel}`,
    `Miniatura personalizada: ${upload.thumbnailSet ? 'sí' : 'no'}`,
    '',
    `Episodio: ${episode.id}`,
    `Fecha programada: ${schedule}`,
    `Duración: ${duration} · ${bpm} BPM`,
    `Canción: ${provider} (${cost})`,
    '',
    `Canal: ${CHANNEL_URL}`,
    `Panel de YouTube Studio: https://studio.youtube.com`,
  ];
  const text = lines.join('\n');

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#fff4f8;font-family:Arial,Helvetica,sans-serif;color:#3d1a4d">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;border:2px solid ${escapeHtml(accent)}">
      <tr><td style="background:${escapeHtml(accent)};padding:18px 24px;color:#ffffff;font-size:20px;font-weight:bold">Lumi y Toto · Nuevo video publicado</td></tr>
      ${hasThumb ? `<tr><td><img src="cid:miniatura-lumi" alt="Miniatura del video" width="600" style="display:block;width:100%;height:auto;border:0"></td></tr>` : ''}
      <tr><td style="padding:24px">
        <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${escapeHtml(title)}</h1>
        ${url ? `<p style="margin:0 0 20px"><a href="${escapeHtml(url)}" style="display:inline-block;background:${escapeHtml(accent)};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">▶ Ver en YouTube</a></p>` : ''}
        <table role="presentation" width="100%" cellpadding="6" cellspacing="0" style="font-size:14px;border-collapse:collapse">
          <tr><td style="color:#7a4b8a">Episodio</td><td><b>${escapeHtml(episode.id)}</b></td></tr>
          <tr><td style="color:#7a4b8a">ID del video</td><td><b>${escapeHtml(upload.videoId || '—')}</b></td></tr>
          <tr><td style="color:#7a4b8a">Privacidad</td><td><b>${escapeHtml(privacyLabel)}</b></td></tr>
          <tr><td style="color:#7a4b8a">Miniatura</td><td><b>${upload.thumbnailSet ? 'Personalizada aplicada ✓' : 'No aplicada (se usó la automática)'}</b></td></tr>
          <tr><td style="color:#7a4b8a">Fecha programada</td><td><b>${escapeHtml(schedule)}</b></td></tr>
          <tr><td style="color:#7a4b8a">Duración / ritmo</td><td><b>${escapeHtml(duration)} · ${escapeHtml(String(bpm))} BPM</b></td></tr>
          <tr><td style="color:#7a4b8a">Canción</td><td><b>${escapeHtml(String(provider))} · ${escapeHtml(String(cost))}</b></td></tr>
        </table>
        <p style="margin:20px 0 0;font-size:13px;color:#7a4b8a">Canal: <a href="${CHANNEL_URL}" style="color:${escapeHtml(accent)}">@LumiyToto</a> · Panel: <a href="https://studio.youtube.com" style="color:${escapeHtml(accent)}">YouTube Studio</a></p>
      </td></tr>
      <tr><td style="background:#fff0f6;padding:14px 24px;font-size:12px;color:#7a4b8a">Enviado automáticamente por el sistema de Lumi y Toto. Un correo por cada video subido.</td></tr>
    </table>
  </td></tr></table></body></html>`;

  return { subject, text, html, thumbFile: hasThumb ? thumbFile : null, thumb2 };
}

/**
 * Envía el aviso del video. No lanza: devuelve {ok, skipped?, error?}.
 */
export async function sendUploadEmail({ episode, upload, build = {}, workDir = '' }) {
  const cfg = emailConfig();
  if (cfg.missing.length) {
    log(SCOPE, `Aviso omitido: faltan variables (${cfg.missing.join(', ')}).`);
    return { ok: false, skipped: true, reason: 'missing_config', missing: cfg.missing };
  }
  const mail = buildEmail({ episode, upload, build, workDir });
  let nodemailer;
  try {
    nodemailer = (await import('nodemailer')).default;
  } catch (err) {
    return { ok: false, skipped: true, reason: 'nodemailer_missing', error: String(err?.message || err) };
  }
  const attachments = mail.thumbFile
    ? [{ filename: `${episode.id}-miniatura.jpg`, path: mail.thumbFile, cid: 'miniatura-lumi', contentType: 'image/jpeg' }]
    : [];

  const attempts = [
    { port: 465, secure: true },
    { port: 587, secure: false, requireTLS: true },
  ];
  let lastErr = null;
  for (const a of attempts) {
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: a.port,
      secure: a.secure,
      requireTLS: a.requireTLS,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: 20000,
      greetingTimeout: 20000,
      socketTimeout: 40000,
    });
    try {
      const info = await withRetry(
        () => transport.sendMail({ from: `"Lumi y Toto" <${cfg.user}>`, to: cfg.to, subject: mail.subject, text: mail.text, html: mail.html, attachments }),
        { tries: 3, baseMs: 3000, maxMs: 12000, label: 'envío de correo', log: (...a2) => log(SCOPE, ...a2) },
      );
      try { transport.close(); } catch { /* ignore */ }
      log(SCOPE, `Aviso enviado a ${cfg.to} (${info.messageId || 'ok'}) por el video ${upload.videoId || ''}.`);
      return { ok: true, to: cfg.to, messageId: info.messageId || null, subject: mail.subject };
    } catch (err) {
      lastErr = err;
      try { transport.close(); } catch { /* ignore */ }
      log(SCOPE, `Envío por el puerto ${a.port} falló: ${err?.message || err}`);
    }
  }
  return { ok: false, error: String(lastErr?.message || lastErr) };
}

/* ----------------------------------- CLI ---------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  (async () => {
    const catalog = loadCatalog();
    const state = loadState();
    const id = args.id || args['episode-id'];
    const episode = findEpisode(catalog, id);
    if (!episode) throw new Error(`Episodio no encontrado: ${id || '(sin --id)'}`);
    const workDir = path.join(P.work, episode.id);
    const upload = readJson(path.join(workDir, 'upload.json'), null) || state.episodes[episode.id] || {};
    if (!upload.videoId) throw new Error(`No hay subida registrada para ${episode.id} (ejecuta upload_youtube o pipeline).`);
    const build = readJson(path.join(workDir, 'build.json'), {});
    if (flag(args, 'dry-run')) {
      const cfg = emailConfig();
      const mail = buildEmail({ episode, upload, build, workDir });
      console.log(JSON.stringify({ dryRun: true, configOk: cfg.missing.length === 0, to: cfg.to, subject: mail.subject, hasThumbnail: !!mail.thumbFile }, null, 2));
      return;
    }
    const res = await sendUploadEmail({ episode, upload, build, workDir });
    console.log(JSON.stringify(res));
    if (!res.ok && !res.skipped) process.exit(1);
  })().catch((err) => {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  });
}
