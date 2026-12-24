#!/usr/bin/env node
/**
 * Asistente LOCAL para obtener el YOUTUBE_REFRESH_TOKEN del canal (se ejecuta
 * una sola vez en tu ordenador; nunca en GitHub Actions ni en el navegador).
 *
 * Requisitos previos (ver docs/SECRETS.md):
 *   1. En Google Cloud Console: activar "YouTube Data API v3" y crear un
 *      cliente OAuth de tipo "Aplicación de escritorio" (o "Aplicación web"
 *      con el redirect URI http://127.0.0.1:43111/oauth2callback).
 *   2. En la pantalla de consentimiento OAuth: añadir tu cuenta de Google del
 *      canal como usuario de prueba y, cuando esté lista, PUBLICAR LA APP
 *      ("Producción"). En modo "Prueba" los refresh tokens caducan a los 7 días.
 *   3. Rellena YOUTUBE_CLIENT_ID y YOUTUBE_CLIENT_SECRET en .env (o pásalos
 *      con --client-id / --client-secret).
 *
 * Uso:
 *   node scripts/youtube_auth.mjs                     → abre el navegador y escucha el callback
 *   node scripts/youtube_auth.mjs --manual            → imprime la URL y pegas la URL de vuelta
 *   node scripts/youtube_auth.mjs --from-url "<url>"  → intercambia directamente el código de esa URL
 *   node scripts/youtube_auth.mjs --save-env          → además guarda YOUTUBE_REFRESH_TOKEN en .env local
 *   Opciones: --redirect-uri <uri>  --port 43111  --no-open
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, P, parseArgs, flag, log, log as _l } from './lib/util.mjs';
import { YOUTUBE_SCOPES } from './upload_youtube.mjs';

const SCOPE = 'youtube-auth';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch { /* el usuario puede abrir la URL a mano */ }
}

function parseCodeFromInput(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (s.includes('code=')) {
    try {
      const u = new URL(s.includes('://') ? s : `http://x/?${s.split('?')[1] || s}`);
      return u.searchParams.get('code');
    } catch {
      const m = s.match(/[?&]code=([^&]+)/);
      return m ? decodeURIComponent(m[1]) : null;
    }
  }
  if (/^[A-Za-z0-9._\-/]+$/.test(s) && s.length > 10) return s; // código pegado tal cual
  return null;
}

function askLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (ans) => { rl.close(); resolve(ans); }));
}

function updateEnvFile(file, key, value) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  const line = `${key}=${value}`;
  if (re.test(text)) text = text.replace(re, line);
  else text += (text.endsWith('\n') || !text ? '' : '\n') + line + '\n';
  fs.writeFileSync(file, text, 'utf8');
}

const args = parseArgs();
const clientId = String(args['client-id'] || process.env.YOUTUBE_CLIENT_ID || '').trim();
const clientSecret = String(args['client-secret'] || process.env.YOUTUBE_CLIENT_SECRET || '').trim();
const port = Number(args.port || process.env.YOUTUBE_AUTH_PORT || 43111);
const redirectUri = String(args['redirect-uri'] || process.env.YOUTUBE_REDIRECT_URI || `http://127.0.0.1:${port}/oauth2callback`).trim();

async function main() {
  if (!clientId || !clientSecret) {
    throw new Error('Faltan YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET. Defínelos en .env o pásalos con --client-id y --client-secret.');
  }
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const url = new URL(AUTH_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', YOUTUBE_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);

  let code = null;
  let codeRedirectUri = redirectUri;

  if (args['from-url']) {
    code = parseCodeFromInput(String(args['from-url']));
    if (!code) throw new Error('No se encontró el parámetro code= en --from-url');
  } else if (flag(args, 'manual')) {
    console.log('\n1) Abre esta URL en el navegador con la cuenta del canal @LumiyToto:\n');
    console.log(url.toString());
    console.log('\n2) Tras aceptar, el navegador intentará abrir ' + redirectUri + ' (puede dar error de conexión: es normal).');
    const ans = await askLine('\nPega aquí la URL completa de la barra de direcciones (o solo el código): ');
    code = parseCodeFromInput(ans);
    if (!code) throw new Error('No se pudo leer el código de lo pegado.');
  } else {
    // Servidor local de callback + lectura opcional por consola (por si el navegador está en otra máquina).
    let resolveCode;
    const codePromise = new Promise((resolve) => { resolveCode = resolve; });
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, `http://127.0.0.1:${port}`);
        if (u.pathname !== '/oauth2callback') {
          res.writeHead(404); res.end('Not found'); return;
        }
        const err = u.searchParams.get('error');
        const c = u.searchParams.get('code');
        const st = u.searchParams.get('state');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (err) {
          res.end('<h2>Autorización cancelada</h2><p>Puedes cerrar esta pestaña.</p>');
          resolveCode({ error: err });
        } else if (st !== state) {
          res.end('<h2>Estado inválido</h2><p>Vuelve a ejecutar el script.</p>');
          resolveCode({ error: 'state_mismatch' });
        } else {
          res.end('<h2>¡Listo! Lumi y Toto ya tienen permiso.</h2><p>Puedes cerrar esta pestaña y volver a la terminal.</p>');
          resolveCode({ code: c });
        }
      } catch (e) {
        res.writeHead(500); res.end('Error');
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    console.log('\nAbre esta URL en el navegador (se intentará abrir sola) con la cuenta del canal:\n');
    console.log(url.toString());
    console.log('\nEsperando la autorización en ' + redirectUri + ' … (Ctrl+C para cancelar)\n');
    if (!flag(args, 'no-open')) openBrowser(url.toString());
    // También aceptamos que se pegue la URL/código en la terminal.
    if (process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.on('line', (line) => {
        if (line.includes('code=') || line.trim().length > 10) {
          const c = parseCodeFromInput(line);
          if (c) resolveCode({ code: c, pasted: true });
        }
      });
      codePromise.finally(() => { try { rl.close(); } catch { /* ignore */ } });
    }
    const result = await Promise.race([
      codePromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('Tiempo de espera agotado (10 min) esperando la autorización.')), 10 * 60 * 1000)),
    ]);
    await new Promise((resolve) => server.close(resolve));
    if (result.error) throw new Error(`Google devolvió error=${result.error}. Si es access_denied, acepta los permisos en la pantalla de consentimiento.`);
    code = result.code;
    if (!code) throw new Error('El callback no trajo el código.');
    if (result.pasted) codeRedirectUri = redirectUri;
  }

  log(SCOPE, 'Canjeando el código por tokens…');
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: codeRedirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const text = await res.text();
  let tok = null;
  try { tok = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok || !tok?.refresh_token) {
    const detail = tok ? `${tok.error || ''} ${tok.error_description || ''}`.trim() : text.slice(0, 300);
    throw new Error(
      `No se obtuvo refresh_token (${detail || `HTTP ${res.status}`}).\n` +
      'Comprueba que: (a) el redirect URI del cliente coincide EXACTAMENTE con ' + codeRedirectUri + '; ' +
      '(b) el cliente OAuth es del mismo proyecto donde activaste YouTube Data API v3; ' +
      '(c) tu cuenta está añadida como usuario de prueba si la app sigue en modo "Prueba".',
    );
  }

  // Verificación: ¿de qué canal son estos tokens?
  let channel = null;
  try {
    const chRes = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true', {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    });
    if (chRes.ok) {
      const ch = (await chRes.json()).items?.[0];
      if (ch) {
        channel = {
          id: ch.id,
          title: ch.snippet?.title,
          customUrl: ch.snippet?.customUrl,
          subscribers: ch.statistics?.subscriberCount,
          videos: ch.statistics?.videoCount,
        };
      }
    }
  } catch { /* verificación best-effort */ }

  const masked = `${tok.refresh_token.slice(0, 6)}…${tok.refresh_token.slice(-4)}`;
  console.log('\n================= RESULTADO =================');
  if (channel) {
    console.log(`Canal autorizado : ${channel.title} (${channel.customUrl || channel.id})`);
    console.log(`Videos / subs    : ${channel.videos ?? '?'} videos · ${channel.subscribers ?? '?'} suscriptores`);
    if (!/Lumi/i.test(channel.title || '')) {
      console.log('⚠️  OJO: el título del canal no contiene "Lumi". ¿Iniciaste sesión con la cuenta correcta?');
    }
  } else {
    console.log('Canal autorizado : (no se pudo verificar el nombre del canal; puede faltar permiso de lectura)');
  }
  console.log(`Scopes           : ${tok.scope || YOUTUBE_SCOPES.join(' ')}`);
  console.log(`Refresh token    : ${masked} (oculto aquí; completo abajo)`);
  console.log('==============================================');
  console.log('\nCopia esta línea como SECRETO de GitHub llamado YOUTUBE_REFRESH_TOKEN (no la pegues en ningún chat):\n');
  console.log(`YOUTUBE_REFRESH_TOKEN=${tok.refresh_token}\n`);
  if (flag(args, 'save-env')) {
    updateEnvFile(path.join(ROOT, '.env'), 'YOUTUBE_REFRESH_TOKEN', tok.refresh_token);
    log(SCOPE, 'Guardado en .env local (archivo ignorado por git).');
  }
  console.log('Recuerda: si la pantalla de consentimiento OAuth está en modo "Prueba", este token caducará en ~7 días.');
  console.log('Publícala en "Producción" (Google Auth Platform → Público / Audiencia) para que no caduque.');
}

main().catch((err) => {
  console.error(`[${SCOPE}] ERROR:`, err?.message || err);
  process.exit(1);
});
