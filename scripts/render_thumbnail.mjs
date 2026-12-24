#!/usr/bin/env node
/**
 * Renderiza la miniatura 1280×720 (JPEG) del episodio con la página
 * `thumbnail.html` (escena 3D de Lumi y Toto + rótulo sticker con el título).
 *
 * Requiere la app construida en work/<id>/app (lo hace build_episode.mjs).
 *
 * Uso:
 *   node scripts/render_thumbnail.mjs --id ep-01-am [--lite] [--software]
 *                                     [--out output/ep-01-am.jpg]
 *                                     [--app work/ep-01-am/app]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, P, parseArgs, flag, log, readJson, writeJson, ensureDir, fileSize, loadCatalog, findEpisode, withRetry, fmtBytes,
} from './lib/util.mjs';
import { serveDir, launchBrowser } from './lib/browser.mjs';
import { buildThumbMeta } from './build_episode.mjs';

const SCOPE = 'thumb';

export async function renderThumbnail({ episode, appDir, out, lite = false, software = false }) {
  const id = episode.id;
  if (!fs.existsSync(path.join(appDir, 'thumbnail.html'))) {
    throw new Error(`No existe ${appDir}/thumbnail.html: ejecuta antes "node scripts/build_episode.mjs --id ${id}"`);
  }
  // La miniatura siempre usa los datos actuales del episodio.
  writeJson(path.join(appDir, 'assets', 'thumb.json'), buildThumbMeta(episode));
  ensureDir(path.dirname(out));
  const tmpOut = out.replace(/\.jpg$/i, '') + '.tmp.jpg';

  return await withRetry(async () => {
    const server = await serveDir(appDir);
    let browser;
    const t0 = Date.now();
    try {
      browser = await launchBrowser({ software });
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      page.on('pageerror', (err) => console.error(`[${SCOPE}] page error:`, err.message));
      const url = `${server.baseUrl}/thumbnail.html${lite ? '?lite=1' : ''}`;
      await page.goto(url, { waitUntil: 'load', timeout: 120000 });
      await page.waitForFunction('window.__thumbReady === true || !!window.__thumbError', null, { timeout: 180000 });
      const err = await page.evaluate(() => window.__thumbError || null);
      if (err) throw new Error('Error en la página de miniatura: ' + err);
      await page.screenshot({ path: tmpOut, type: 'jpeg', quality: 92, fullPage: false });
      const size = fileSize(tmpOut);
      if (size < 15_000) throw new Error(`Miniatura sospechosamente pequeña (${size} B)`);
      if (size > 2 * 1024 * 1024) throw new Error(`Miniatura supera 2 MB (${fmtBytes(size)})`);
      fs.renameSync(tmpOut, out);
      const ms = Date.now() - t0;
      log(SCOPE, `[${id}] miniatura ${path.relative(ROOT, out)} (${fmtBytes(size)}) en ${(ms / 1000).toFixed(1)}s`);
      return { out, bytes: size, ms, lite, software };
    } catch (e) {
      try { fs.rmSync(tmpOut, { force: true }); } catch { /* ignore */ }
      throw e;
    } finally {
      try { await browser?.close(); } catch { /* ignore */ }
      await server.close();
    }
  }, { tries: 2, baseMs: 1500, label: 'miniatura', log: (...a) => log(SCOPE, ...a) });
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
    const out = path.resolve(String(args.out || path.join(P.output, `${episode.id}.jpg`)));
    const res = await renderThumbnail({
      episode,
      appDir,
      out,
      lite: flag(args, 'lite'),
      software: flag(args, 'software'),
    });
    writeJson(path.join(workDir, 'thumbnail.json'), { ...res, out, renderedAt: new Date().toISOString() });
    console.log(JSON.stringify({ ok: true, id: episode.id, out, bytes: res.bytes }));
  } catch (err) {
    console.error(`[${SCOPE}] ERROR:`, err?.message || err);
    process.exit(1);
  }
}
