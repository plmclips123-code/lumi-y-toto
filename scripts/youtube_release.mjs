#!/usr/bin/env node
/**
 * Cambia la privacidad de videos ya publicados en YouTube (p. ej. de
 * "private" a "public" cuando el canal supera la auditoría de YouTube).
 *
 * Uso:
 *   node scripts/youtube_release.mjs --privacy public [--dry-run] [--limit N] [--id ep-01-am]
 *
 * También actualiza state/published.json (privacyStatus). En GitHub Actions se
 * ejecuta con el workflow manual "release.yml" (Actions → Liberar videos).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, flag, log, loadState, saveState, withRetry, loadCatalog } from './lib/util.mjs';
import { getAccessToken, ALLOWED_PRIVACY } from './upload_youtube.mjs';

const SCOPE = 'release';
const API = 'https://www.googleapis.com/youtube/v3';

async function updatePrivacyOnce(videoId, privacyStatus) {
  let token = await getAccessToken();
  const call = (t) => fetch(`${API}/videos?part=status`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: videoId, status: { privacyStatus } }),
  });
  let res = await call(token);
  if (res.status === 401) {
    token = await getAccessToken({ force: true });
    res = await call(token);
  }
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      msg = j?.error?.message || msg;
      if (j?.error?.errors?.[0]?.reason) msg += ` (${j.error.errors[0].reason})`;
    } catch { /* ignore */ }
    const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
    const err = new Error(`videos.update HTTP ${res.status}: ${msg}`);
    err.status = res.status;
    err.noRetry = !retryable;
    throw err;
  }
  const j = JSON.parse(text);
  return { videoId: j.id || videoId, privacyStatus: j.status?.privacyStatus || privacyStatus };
}

export async function releaseVideos({ privacy = 'public', dryRun = false, limit = 0, onlyIds = [] } = {}) {
  if (!ALLOWED_PRIVACY.includes(privacy)) throw new Error(`Privacidad inválida: ${privacy}`);
  const state = loadState();
  const catalog = loadCatalog();
  const order = new Map(catalog.episodes.map((e, i) => [e.id, i]));
  let ids = Object.keys(state.episodes)
    .filter((id) => {
      const r = state.episodes[id];
      return r && r.status === 'published' && r.videoId && r.privacyStatus !== privacy && !String(r.videoId).startsWith('dryrun-');
    })
    .sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9));
  if (onlyIds.length) ids = ids.filter((id) => onlyIds.includes(id));
  if (limit > 0) ids = ids.slice(0, limit);
  log(SCOPE, `${ids.length} video(s) a cambiar a privacidad "${privacy}"${dryRun ? ' (dry-run)' : ''}.`);
  const changed = [];
  const failed = [];
  for (const id of ids) {
    const rec = state.episodes[id];
    if (dryRun) {
      log(SCOPE, `[dry-run] ${id} · ${rec.videoId} · ${rec.privacyStatus} → ${privacy}`);
      changed.push({ id, videoId: rec.videoId, from: rec.privacyStatus, to: privacy, dryRun: true });
      continue;
    }
    try {
      const r = await withRetry(() => updatePrivacyOnce(rec.videoId, privacy), {
        tries: 3, baseMs: 2500, label: `videos.update ${id}`, log: (...a) => log(SCOPE, ...a),
      });
      rec.prevPrivacyStatus = rec.prevPrivacyStatus || rec.privacyStatus;
      rec.privacyStatus = r.privacyStatus;
      rec.releasedAt = new Date().toISOString();
      rec.error = null;
      saveState(state);
      log(SCOPE, `✓ ${id} (${rec.videoId}) ahora es ${r.privacyStatus}`);
      changed.push({ id, videoId: rec.videoId, to: r.privacyStatus });
    } catch (err) {
      log(SCOPE, `✗ ${id} (${rec.videoId}): ${err?.message || err}`);
      failed.push({ id, videoId: rec.videoId, error: String(err?.message || err) });
    }
  }
  return { ok: failed.length === 0, privacy, dryRun, changed, failed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs();
  const ids = String(args.id || args['episode-id'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  releaseVideos({
    privacy: String(args.privacy || process.env.YOUTUBE_PRIVACY || 'public'),
    dryRun: flag(args, 'dry-run'),
    limit: Number(args.limit || 0),
    onlyIds: ids,
  }).then((r) => {
    console.log(JSON.stringify(r));
    if (!r.ok) process.exit(1);
  }).catch((err) => {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  });
}
