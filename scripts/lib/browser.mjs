/**
 * Servidor estático mínimo + lanzamiento de Chrome headless (playwright-core)
 * compartido por renderizadores de video, miniaturas y QA.
 */
import express from 'express';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

/** Busca un Chrome/Chromium utilizable (sistema o el descargado por Playwright). */
export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe') : null,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* ignore */ }
  }
  // Chromium gestionado por Playwright (`npx playwright-core install chromium`).
  try {
    const pw = chromium.executablePath();
    if (pw && fs.existsSync(pw)) return pw;
  } catch { /* ignore */ }
  return null;
}

/** Sirve una carpeta construida (dist) en un puerto local efímero. */
export async function serveDir(dir) {
  const index = path.join(dir, 'index.html');
  if (!fs.existsSync(index)) throw new Error(`No existe ${index}: falta construir la app (build_episode)`);
  const app = express();
  app.use(express.static(dir, { etag: true, maxAge: 0, fallthrough: true }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(index);
  });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const port = server.address().port;
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export function chromeArgs({ software = false } = {}) {
  const args = [
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-device-scale-factor=1',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--no-first-run',
    '--no-default-browser-check',
  ];
  if (software) {
    // Render por software (SwiftShader): imprescindible en runners sin GPU.
    args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu');
  } else {
    args.push('--enable-gpu-rasterization');
  }
  if (process.platform === 'linux' || process.env.CI) args.push('--no-sandbox');
  return args;
}

export async function launchBrowser({ software = false, executablePath } = {}) {
  const chrome = executablePath || findChrome();
  if (!chrome) {
    throw new Error('No se encontró Chrome/Chromium. Define CHROME_PATH o ejecuta: npx playwright-core install chromium');
  }
  return chromium.launch({ executablePath: chrome, headless: true, args: chromeArgs({ software }) });
}
