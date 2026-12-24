#!/usr/bin/env node
/**
 * Subida de un episodio a YouTube con la API oficial de datos v3:
 *   - OAuth 2.0 (refresh token → access token; nunca hay claves en el frontend)
 *   - videos.insert con carga reanudable (resumable upload)
 *   - videos.update de miniatura (thumbnails.set) — best-effort: si el canal
 *     aún no está verificado para miniaturas personales, el video se publica igual
 *   - privacidad configurable (por defecto "private" hasta superar la auditoría
 *     de YouTube; se cambia con la variable YOUTUBE_PRIVACY=public)
 *   - vídeo marcado como "hecho para niños" (selfDeclaredMadeForKids → COPPA)
 *
 * Variables de entorno:
 *   YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN
 *   YOUTUBE_PRIVACY = private | unlisted | public   (por defecto private)
 *
 * Uso:
 *   node scripts/upload_youtube.mjs --id ep-01-am [--dry-run] [--privacy public]
 *                                   [--no-thumbnail] [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, P, parseArgs, flag, log, readJson, writeJson, ensureDir, fileSize, withRetry, loadCatalog, findEpisode,
  loadState, saveState, normalizeState, recalcTotals, isPublished, sleep,
} from './lib/util.mjs';

const SCOPE = 'youtube';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://www.googleapis.com/youtube/v3';
const UPLOAD_BASE = 'https://www.googleapis.com/upload/youtube/v3';
export const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube'];
export const ALLOWED_PRIVACY = ['private', 'unlisted', 'public'];

/* ---------------------------------- OAuth --------------------------------- */

function oauthConfig() {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.YOUTUBE_REFRESH_TOKEN || '').trim();
  const missing = [];
  if (!clientId) missing.push('YOUTUBE_CLIENT_ID');
  if (!clientSecret) missing.push('YOUTUBE_CLIENT_SECRET');
  if (!refreshToken) missing.push('YOUTUBE_REFRESH_TOKEN');
  return { clientId, clientSecret, refreshToken, missing };
}

let tokenCache = null; // { accessToken, expiresAt }

/** Obtiene un access token a partir del refresh token (con caché en memoria). */
export async function getAccessToken({ force = false } = {}) {
  if (!force && tokenCache && Date.now() < tokenCache.expiresAt - 60_000) return tokenCache.accessToken;
  const { clientId, clientSecret, refreshToken, missing } = oauthConfig();
  if (missing.length) {
    const err = new Error(`Faltan secretos de YouTube: ${missing.join(', ')}`);
    err.noRetry = true;
    throw err;
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok || !json?.access_token) {
    const code = json?.error || `HTTP ${res.status}`;
    const desc = json?.error_description || text.slice(0, 300);
    const err = new Error(
      `No se pudo renovar el token de YouTube (${code}: ${desc}). ` +
      (String(code) === 'invalid_grant'
        ? 'El refresh token caducó o fue revocado: si la app OAuth estaba en modo "Prueba", los tokens vencen a los 7 días. Publica la app OAuth en "Producción" y vuelve a ejecutar scripts/youtube_auth.mjs.'
        : 'Revisa YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / YOUTUBE_REFRESH_TOKEN.'),
    );
    err.noRetry = true;
    err.oauthError = code;
    throw err;
  }
  tokenCache = {
    accessToken: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000,
  };
  log(SCOPE, `Access token de YouTube renovado (caduca en ${Math.round(Number(json.expires_in || 3600) / 60)} min).`);
  return tokenCache.accessToken;
}

/** Ejecuta una petición autenticada; si YouTube responde 401 renueva el token y reintenta una vez. */
async function authedFetch(url, makeOptions) {
  let token = await getAccessToken();
  let res = await fetch(url, makeOptions(token));
  if (res.status === 401) {
    token = await getAccessToken({ force: true });
    res = await fetch(url, makeOptions(token));
  }
  return res;
}

function parseGoogleError(text) {
  try {
    const j = JSON.parse(text);
    const e = j?.error;
    if (typeof e === 'string') return { message: e, reason: j.error_description || e, status: '' };
    const first = e?.errors?.[0] || {};
    return { message: e?.message || text.slice(0, 300), reason: first.reason || '', status: e?.status || '' };
  } catch {
    return { message: text.slice(0, 300), reason: '', status: '' };
  }
}

/** Información del canal autenticado (para comprobar credenciales). */
export async function fetchChannelInfo() {
  const res = await authedFetch(`${API_BASE}/channels?part=snippet,statistics,contentDetails&mine=true`, (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  const text = await res.text();
  if (!res.ok) {
    const ge = parseGoogleError(text);
    const err = new Error(`channels.list falló (HTTP ${res.status}): ${ge.message}`);
    err.status = res.status;
    return { ok: false, error: err.message };
  }
  const j = JSON.parse(text);
  const ch = j.items?.[0];
  if (!ch) return { ok: false, error: 'La cuenta autenticada no tiene canal de YouTube.' };
  return {
    ok: true,
    id: ch.id,
    title: ch.snippet?.title || '',
    customUrl: ch.snippet?.customUrl || '',
    subscribers: ch.statistics?.subscriberCount ?? null,
    videos: ch.statistics?.videoCount ?? null,
    uploadsPlaylist: ch.contentDetails?.relatedPlaylists?.uploads || null,
  };
}

/* ------------------------------ datos del video ----------------------------- */

export function resolvePrivacyStatus(explicit = '') {
  const raw = String(explicit || process.env.YOUTUBE_PRIVACY || 'private').trim().toLowerCase();
  if (!ALLOWED_PRIVACY.includes(raw)) {
    throw new Error(`YOUTUBE_PRIVACY inválido: "${raw}". Valores permitidos: ${ALLOWED_PRIVACY.join(', ')}`);
  }
  return raw;
}

/** Limpia y ajusta los metadatos a los límites de YouTube. */
export function sanitizeMetadata({ title, description, tags, categoryId = '24', language = 'es' }) {
  let t = String(title || 'Lumi y Toto · Canción infantil').replace(/\s+/g, ' ').trim();
  if (t.length > 100) t = t.slice(0, 99).trim() + '…';
  let d = String(description || '').trim();
  if (d.length > 5000) d = d.slice(0, 4990).trim() + '\n…';
  // YouTube limita el conjunto de etiquetas a 500 caracteres (incluidas comas).
  let total = 0;
  const cleanTags = [];
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = String(raw).replace(/\s+/g, ' ').trim();
    if (!tag) continue;
    const cost = tag.length + 1 + (tag.includes(' ') ? 2 : 0);
    if (total + cost > 470) continue;
    total += cost;
    cleanTags.push(tag);
  }
  return {
    title: t,
    description: d,
    tags: cleanTags,
    categoryId: String(categoryId || '24'),
    language: language || 'es',
    totalTagChars: total,
  };
}

/* ------------------------------ subida de video ---------------------------- */

async function insertVideoOnce({ buffer, meta, privacyStatus }) {
  const body = {
    snippet: {
      title: meta.title,
      description: meta.description,
      tags: meta.tags,
      categoryId: meta.categoryId,
      defaultLanguage: meta.language,
      defaultAudioLanguage: meta.language,
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: true, // COPPA: contenido hecho para niños
      embeddable: true,
      license: 'youtube',
    },
  };
  const initUrl = `${UPLOAD_BASE}/videos?uploadType=resumable&part=snippet,status`;
  const init = await authedFetch(initUrl, (token) => ({
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(buffer.length),
      'X-Upload-Content-Type': 'video/mp4',
    },
    body: JSON.stringify(body),
  }));
  if (!init.ok) {
    const ge = parseGoogleError(await init.text());
    const retryable = init.status === 429 || init.status >= 500;
    const hint =
      ge.reason === 'quotaExceeded' ? ' — se agotó la cuota diaria de la API de YouTube (10 000 unidades/día; cada subida ~1600).' :
      ge.reason === 'uploadLimitExceeded' ? ' — la cuenta alcanzó su límite diario de subidas.' :
      init.status === 403 ? ' — revisa que el canal haya completado la verificación de la cuenta de YouTube.' : '';
    const err = new Error(`videos.insert (inicio) HTTP ${init.status}: ${ge.message}${hint}`);
    err.status = init.status;
    err.reason = ge.reason;
    err.noRetry = !retryable;
    throw err;
  }
  const location = init.headers.get('location');
  if (!location) throw new Error('videos.insert no devolvió la URL de sesión reanudable (Location).');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15 * 60 * 1000);
  let put;
  try {
    const token = await getAccessToken();
    put = await fetch(location, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'video/mp4',
        'Content-Length': String(buffer.length),
      },
      body: buffer,
      signal: ctrl.signal,
    });
  } catch (e) {
    const err = new Error(`videos.insert (subida) falló por red: ${e?.message || e}`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const text = await put.text();
  if (!put.ok) {
    const ge = parseGoogleError(text);
    const retryable = put.status === 401 || put.status === 408 || put.status === 429 || put.status >= 500;
    const err = new Error(`videos.insert (subida) HTTP ${put.status}: ${ge.message}`);
    err.status = put.status;
    err.reason = ge.reason;
    err.noRetry = !retryable;
    throw err;
  }
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!json?.id) throw new Error('videos.insert no devolvió el id del video: ' + text.slice(0, 300));
  return json;
}

/**
 * Sube el archivo de video y devuelve { videoId, url, privacyStatus, ... }.
 */
export async function uploadVideo({ file, title, description, tags, privacyStatus, dryRun = false, categoryId = '24', language = 'es', metaLog = (() => {}) }) {
  if (!ALLOWED_PRIVACY.includes(privacyStatus)) throw new Error(`Privacidad inválida: ${privacyStatus}`);
  const meta = sanitizeMetadata({ title, description, tags, categoryId, language });
  if (dryRun) {
    const fakeId = 'dryrun-' + Date.now().toString(36);
    log(SCOPE, `[dry-run] no se sube nada. Se enviaría "${meta.title}" (${privacyStatus}, kids) con ${meta.tags.length} etiquetas.`);
    return { videoId: fakeId, url: null, dryRun: true, privacyStatus, title: meta.title, tags: meta.tags, uploadedAt: new Date().toISOString() };
  }
  const size = fileSize(file);
  if (size < 50_000) throw new Error(`El video no existe o es demasiado pequeño: ${file}`);
  const buffer = fs.readFileSync(file);
  log(SCOPE, `Subiendo ${path.basename(file)} (${(size / 1048576).toFixed(1)} MB) → "${meta.title}" · privacidad: ${privacyStatus} · hecho para niños`);

  let uploaded = null;
  try {
    uploaded = await withRetry(() => insertVideoOnce({ buffer, meta, privacyStatus }), {
      tries: 3, baseMs: 4000, maxMs: 30000, label: 'videos.insert', log: (...a) => log(SCOPE, ...a),
    });
  } catch (err) {
    metaLog({ error: err.message });
    throw err;
  }
  const videoId = uploaded.id;
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  log(SCOPE, `Video subido: ${url} (estado: ${uploaded.status?.uploadStatus || '?'}, privacidad: ${uploaded.status?.privacyStatus || privacyStatus})`);
  return {
    videoId,
    url,
    dryRun: false,
    privacyStatus: uploaded.status?.privacyStatus || privacyStatus,
    title: uploaded.snippet?.title || meta.title,
    tags: meta.tags,
    uploadedAt: uploaded.snippet?.publishedAt || new Date().toISOString(),
    uploadStatus: uploaded.status?.uploadStatus || null,
  };
}

/** Establece la miniatura personalizada (best-effort, no lanza). */
export async function setThumbnail(videoId, imageFile) {
  try {
    if (!imageFile || fileSize(imageFile) < 5000) return { ok: false, error: 'miniatura no encontrada' };
    if (fileSize(imageFile) > 2 * 1024 * 1024) return { ok: false, error: 'miniatura supera 2 MB' };
    const buffer = fs.readFileSync(imageFile);
    let lastErr = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await authedFetch(`${UPLOAD_BASE}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, (token) => ({
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg', 'Content-Length': String(buffer.length) },
        body: buffer,
      }));
      const text = await res.text();
      if (res.ok) {
        log(SCOPE, `Miniatura personalizada aplicada al video ${videoId}.`);
        return { ok: true };
      }
      const ge = parseGoogleError(text);
      lastErr = `HTTP ${res.status}: ${ge.message}`;
      const hint = res.status === 403
        ? ' (el canal probablemente aún no está verificado por teléfono para miniaturas personalizadas)'
        : '';
      if (res.status >= 500 || res.status === 429) { await sleep(2000 * attempt); continue; }
      log(SCOPE, `Aviso: no se pudo poner la miniatura (${lastErr})${hint}. El video queda publicado con miniatura automática.`);
      return { ok: false, error: lastErr + hint };
    }
    return { ok: false, error: lastErr };
  } catch (err) {
    log(SCOPE, `Aviso: error al subir la miniatura: ${err?.message || err}`);
    return { ok: false, error: String(err?.message || err) };
  }
}

/* ----------------------------------- CLI ---------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  (async () => {
    const catalog = loadCatalog();
    const id = args.id || args['episode-id'];
    const episode = findEpisode(catalog, id);
    if (!episode) throw new Error(`Episodio no encontrado: ${id || '(sin --id)'}`);
    const state = loadState();
    const dryRun = flag(args, 'dry-run');
    if (isPublished(state, episode.id) && !flag(args, 'force')) {
      log(SCOPE, `${episode.id} ya está publicado (${state.episodes[episode.id].videoId}). Usa --force para volver a subirlo.`);
      return;
    }
    const privacy = resolvePrivacyStatus(args.privacy ? String(args.privacy) : '');
    const workDir = path.join(P.work, episode.id);
    const videoFile = path.resolve(String(args.video || path.join(P.output, `${episode.id}.mp4`)));
    const thumbFile = path.resolve(String(args.thumbnail || path.join(P.output, `${episode.id}.jpg`)));
    const build = readJson(path.join(workDir, 'build.json'), {});

    const up = await uploadVideo({
      file: videoFile, title: episode.videoTitle, description: episode.description, tags: episode.tags,
      privacyStatus: privacy, dryRun,
    });
    let thumb = { ok: false, error: 'omitida' };
    if (!dryRun && !flag(args, 'no-thumbnail')) thumb = await setThumbnail(up.videoId, thumbFile);
    if (dryRun) {
      console.log(JSON.stringify({ ok: true, dryRun: true, id: episode.id, privacyStatus: privacy, title: up.title }));
      return;
    }

    const now = new Date().toISOString();
    const prev = state.episodes[episode.id] || {};
    state.episodes[episode.id] = {
      ...prev,
      status: 'published',
      publishedAt: up.uploadedAt || now,
      uploadedAt: now,
      videoId: up.videoId,
      url: up.url,
      privacyStatus: up.privacyStatus,
      thumbnailSet: !!thumb.ok,
      thumbnailError: thumb.ok ? null : (thumb.error || null),
      title: up.title,
      duration: Number(build?.meta?.duration || 0) || null,
      songProvider: build?.song?.provider || prev.songProvider || 'unknown',
      costUsd: Number(build?.song?.costUsd || prev.costUsd || 0),
      emailedAt: null,
    };
    if (!state.pendingEmails.includes(episode.id)) state.pendingEmails.push(episode.id);
    recalcTotals(state);
    saveState(state);
    writeJson(path.join(workDir, 'upload.json'), { ...up, thumbnail: thumb });
    console.log(JSON.stringify({ ok: true, id: episode.id, videoId: up.videoId, url: up.url, privacy: up.privacyStatus, thumbnailSet: !!thumb.ok }));
  })().catch((err) => {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  });
}
