# Lumi y Toto – Canciones Infantiles 🎵

Sistema completo y **original** para un canal de YouTube infantil (`@LumiyToto`):
**360 episodios** (2 videos al día durante 6 meses, del **1 de enero al 29 de junio
de 2027**) con letra, canción con IA, voces, animación 3D, miniatura, subida
automática a YouTube y correo de aviso por cada video.

- **Repositorio:** <https://github.com/plmclips123-code/lumi-y-toto>
- **Canal:** «Lumi y Toto – Canciones Infantiles» · `@LumiyToto`
- **Todo corre en GitHub Actions** (sin servidores ni costes fijos).
- **Secretos y puesta en marcha (valores exactos):** [`docs/SECRETS.md`](docs/SECRETS.md)

> El repositorio está terminado y verificado sin gastar créditos: las pruebas
> locales se hicieron en modo `--offline`. No se paga nada hasta que pegues las
> claves y ejecutes la primera subida real.

---

## 1. Cómo funciona

Cada ejecución diaria (2 al día) coge **el siguiente episodio pendiente** del
catálogo (o el `episode_id` que indiques) y hace todo el proceso:

```
catálogo (360 episodios, fechas y 2 slots/día)
   │
   ├─ 1. Canción original con IA (BlueMetal Music API)   → work/<id>/song_raw.wav
   ├─ 2. Audio: alinear letra + voces + SFX + master      → work/<id>/audio/
   │     (faster-whisper + FFmpeg + voces cacheadas)          final_mix.wav/.mp3, song.json
   ├─ 3. App Three.js por episodio (Vite)                 → work/<id>/app/
   ├─ 4. Miniatura 1280×720 (escena 3D + sticker)         → output/<id>.jpg
   ├─ 5. Video 1280×720 @ 30 fps por trozos + audio       → output/<id>.mp4
   ├─ 6. Subida a YouTube (privado por defecto) + miniatura → videoId
   ├─ 7. Correo de aviso (Gmail SMTP) con enlace y datos
   └─ 8. Guardar state/published.json en el repositorio (siempre)
```

### Calendario

| Cuándo | Qué hace |
|---|---|
| **11:00 UTC** (cron `0 11 * * *`) | Publica el siguiente episodio pendiente (slot `am`) |
| **20:00 UTC** (cron `0 20 * * *`) | Publica el siguiente episodio pendiente (slot `pm`) |

- Los episodios tienen fecha asignada en el catálogo (mañana/tarde). Las
  ejecuciones consumen el catálogo **en orden**: si un día falla una subida, el
  siguiente cron reintenta ese mismo episodio (no se salta ni se duplica).
- En Actions → **Publicar videos diarios** → **Run workflow** puedes lanzarlo a
  mano (`count`, `episode_id` y `dry_run`).
- Concurrencia bloqueada (`concurrency: lumi-y-toto-pipeline`): dos ejecuciones
  no pueden procesar el mismo episodio ni pisar el estado a la vez.
- `state/published.json` se commitea en `main` en un paso `if: always()` con el
  `GITHUB_TOKEN` integrado. Un episodio solo cuenta como publicado si YouTube
  devolvió un `videoId` real.

---

## 2. Qué hay dentro del canal

- **360 episodios únicos**: 60 temas infantiles (animales, colores, números,
  letras, vehículos, rutinas, emociones, naturaleza, cuerpo, comida, oficios…),
  6 estructuras de canción, 9 ambientes/paletas y decoración propia por episodio.
- **Letras originales en español neutro** (30 versos cantados + puente con
  conteo, saltos, palmadas y «¡a congelar!»). Cada episodio tiene letra, título
  de canción, título de video y descripción propios; sin nombres de personajes
  dentro de la letra cantada.
- **Canción**: voz principal infantil femenina + instrumental alegre (ukelele,
  glockenspiel, marimba, palmas), ~2:15–2:52, semilla fija por episodio.
- **Voces de Lumi y Toto**: `es-MX-DaliaNeural` y `es-US-PalomaNeural` (voces
  neuronales de Edge TTS, cacheadas en `assets/voice/sp1..sp6.mp3`; no se
  depende de TTS diario). Lumi y Toto hablan en la intro y la despedida.
- **Video 3D (Three.js)**: Lumi (niña con pelo morado) y Toto (dinosaurio verde
  con bombillas de colores) en jardín, casita, cielo y final; cámara y planos
  deterministas por semilla; karaoke, burbujas, aplausos, saltos, congelación,
  confeti, títulos y tarjeta final. Cada episodio varía escenario, decoración,
  colores, gestos y planos.
- **Miniatura propia por episodio** (1280×720 JPEG): escena 3D + sticker con el
  título, tipo de canción y marca «LUMI Y TOTO».
- **Metadatos listos para YouTube**: título llamativo con emoji (≤100), descripción
  con emoji (≤5000), etiquetas (≤500), categoría 24 (Entretenimiento), idioma
  `es` y **`selfDeclaredMadeForKids: true`** (contenido hecho para niños, COPPA).

---

## 3. Audio (paso 2)

`scripts/audio/build_audio.py` (Python 3.12) hace todo el máster:

1. Decodifica la canción cruda (`song_raw.wav`) con FFmpeg (48 kHz estéreo).
2. Detecta el tempo real y la fase del beat (≈120 BPM; `beatOffset`, `barPeriod`).
3. **Alinea la letra** a la canción con `faster-whisper` (modelo `small`) y una
   DP difusa monotónica (`scripts/audio/align_lyrics.py`). Si la cobertura es
   baja o falla la transcripción, usa reparto proporcional por secciones (la
   canción no se rompe nunca por un fallo de alineación).
4. Inserta las **6 frases habladas** cacheadas (`assets/voice/sp1..sp6.mp3`) en
   intro y despedida, ajustando el tempo si hace falta (comprobado: `atempo=1/tempo`).
5. Aplica **SFX** generados por síntesis (campanitas para contar 1-2-3, palmadas,
   «pop» de burbujas, brillos, congelación) en los instantes de la letra.
6. Mezcla, limita y masteriza con `loudnorm` (≈ −15 LUFS, −1.5 dBTP) →
   `final_mix.wav` + `final_mix.mp3`.
7. Exporta `song.json` (letra con tiempos por palabra, secciones, envelope a
   50 Hz, eventos y paleta) y `audio_report.json` (duración, BPM, cobertura de
   alineación, tiempos de cada etapa).

CLI:

```powershell
python -X utf8 scripts/audio/build_audio.py `
  --episode work/ep-01-am/episode.json `
  --song work/ep-01-am/song_raw.wav `
  --out work/ep-01-am/audio `
  [--voice-dir assets/voice] [--model small] [--no-whisper] [--keep-intermediate]
```

Salidas en `--out`: `final_mix.wav`, `final_mix.mp3`, `song.json`,
`audio_report.json`. `--no-whisper` salta la transcripción (reparto proporcional,
más rápido para pruebas). La primera vez que se usa Whisper descarga el modelo
(~480 MB para `small`) desde HuggingFace; en Actions se cachea con `actions/cache`.

---

## 4. Video 3D y miniatura

- App Three.js + Vite en `src/`, `index.html` (experiencia en vivo) y
  `thumbnail.html` (miniatura). La app **no llama a ninguna API**: solo descarga
  assets estáticos; las claves viven únicamente como secretos de Actions (o `.env`
  local ignorado por git).
- Para cada episodio, `build_episode.mjs` copia `song.json`, `final_mix.wav/mp3`,
  `episode.json` y `thumb.json` a `public/assets/` (ignorados por git) y compila
  la app a `work/<id>/app/`.
- `render_episode.mjs` abre Chrome headless con `?render=1&lite=1`, captura los
  fotogramas de forma determinista (`window.__render.captureFrames`) y los manda
  a FFmpeg (H.264 + AAC) **por trozos de 15 s**:
  - modo **`lite`** (sin antialias ni sombras, menos confeti y partículas),
  - modo **`software`** (`--use-gl=angle --use-angle=swiftshader
    --enable-unsafe-swiftshader --disable-gpu`) para runners sin GPU,
  - cada trozo se guarda en `work/<id>/chunks/part_NN.mp4` y se reutiliza si se
    reanuda; hasta 3 intentos por trozo, 30 min por trozo,
  - al final concatena sin recodificar y añade `final_mix.wav` en AAC 192 kbps.
  - salida: `output/<id>.mp4` (1280×720, 30 fps, H.264+AAC). Se verifica con
    `ffprobe` (duración, vídeo y audio presentes) antes de darlo por bueno.
- `render_thumbnail.mjs` renderiza la miniatura 3D + sticker a 1280×720 JPEG q92
  → `output/<id>.jpg` (≤2 MB).

Tiempos de referencia: la máquina local de desarrollo (i3 de 2 núcleos, sin GPU)
tardó ~1 min en construir el audio con `base` y ~1,5 s/fotograma en SwiftShader;
en un runner de Actions de 4 vCPU el render completo suele quedar muy por debajo
del timeout del job (350 min). Aun así, los trozos de 15 s y los reintentos
permiten reanudar sin perder lo ya renderizado dentro de la misma ejecución.

Prueba local de un episodio:

```powershell
npm install
node scripts/build_episode.mjs --id ep-01-am --offline --song-file C:\ruta\cancion.wav
node scripts/render_thumbnail.mjs --id ep-01-am --lite
node scripts/render_episode.mjs --id ep-01-am --lite --force   # en local con GPU
```

(Opcional: `--software` para probar como en Actions; `--max-seconds 12 --chunk 6`
para un video corto de prueba.)

---

## 5. Subida a YouTube y correo

`scripts/upload_youtube.mjs`:

- OAuth 2.0 con refresh token (`scripts/youtube_auth.mjs` se ejecuta **una sola
  vez en tu PC** para obtenerlo; nunca se ejecuta en Actions ni en el navegador).
- `videos.insert` con carga reanudable, `categoryId: 24`, `defaultLanguage: es`,
  `selfDeclaredMadeForKids: true`, privacidad `YOUTUBE_PRIVACY` (**por defecto
  `private`**; `unlisted` o `public` cuando elijas).
- `thumbnails.set` (miniatura personalizada) es **best-effort**: si YouTube lo
  rechaza (p. ej. canal aún sin verificar para miniaturas), el video se publica
  igual, el estado guarda `thumbnailSet: false` y el error, y el correo lo indica.
- Reintentos con espera creciente ante 429/5xx/red; los errores 401 renuevan el
  token; los errores de cuota o permisos fallan con un mensaje claro y **no**
  marcan el episodio como publicado.
- Si la subida tuvo éxito pero falla algo posterior (miniatura/correo), el
  episodio ya está guardado con su `videoId`: no se vuelve a subir.

`scripts/notify.mjs` envía **un correo por cada video subido** por Gmail SMTP
(`smtp.gmail.com:465`/`587`, contraseña de aplicación) a `MAIL_TO` (o a
`GMAIL_USER`), con título, enlace, ID, privacidad, episodio, fecha programada,
duración, coste y miniatura adjunta. Si faltan variables de correo, no rompe la
subida: el aviso queda en `pendingEmails` y se enviará cuando estén configuradas
(o en la siguiente ejecución si fue un fallo temporal). Los avisos pendientes se
reintentan al principio de cada ejecución.

Estado en `state/published.json` (formato v2):

```json
{
  "version": 2,
  "startDate": "2027-01-01",
  "updatedAt": "…",
  "episodes": {
    "ep-01-am": {
      "status": "published",
      "publishedAt": "…", "uploadedAt": "…",
      "videoId": "…", "url": "https://www.youtube.com/watch?v=…",
      "privacyStatus": "private",
      "thumbnailSet": true, "thumbnailError": null,
      "title": "…", "duration": 146.24, "bpm": 119.97,
      "songProvider": "bluemetal", "costUsd": 0.004,
      "emailedAt": "…", "emailStatus": "sent"
    }
  },
  "pendingEmails": [],
  "totals": { "songs": 1, "costUsd": 0.004 },
  "lastRun": { "…": "…" }
}
```

Un episodio solo tiene `status: "published"` con `videoId` real. Si algo falla
antes, se guarda `status: "failed"` con el error y el siguiente cron lo reintenta.

---

## 6. Privacidad y auditoría de YouTube (importante)

- **Hasta superar la auditoría de la API de YouTube**, los proyectos nuevos solo
  pueden subir videos que quedan **en privado**. Por eso el valor inicial de la
  variable `YOUTUBE_PRIVACY` es `private`: los videos se suben y se revisan en
  YouTube Studio sin exponerse al público.
- Cuando el canal supere la auditoría (`YouTube API Services - Audit and Quota
  Extension`), cambia la variable `YOUTUBE_PRIVACY` a `public` y lanza el
  workflow manual **«Liberar videos (privado → público)»** para publicar los ya
  subidos. Detalles paso a paso en [`docs/SECRETS.md`](docs/SECRETS.md) §4.
- **Publica la app OAuth en «Producción»** (Google Auth Platform): en modo
  «Prueba» los refresh tokens caducan a los 7 días y las subidas fallarían. El
  aviso de «aplicación no verificada» es normal en uso personal; pulsa
  «Configuración avanzada → Ir a … (no seguro)» al autorizar.
- Cuota de YouTube Data API v3: 10 000 unidades/día. Cada subida ≈ 1 600
  unidades; dos al día (3 200) + miniaturas + cambios de privacidad es de sobra.
  No crees proyectos paralelos.

---

## 7. Costes

| Concepto | Coste |
|---|---|
| GitHub Actions (repo público) | **0 €** (minutos gratuitos; el render cabe de sobra en el timeout de 350 min) |
| BlueMetal Music API | **$4 por 1000 canciones** ≈ $0,004 por episodio · **$0,24/mes** (60 videos) · **≈ $1,44** los 360 episodios. Las generaciones fallidas no se cobran |
| YouTube Data API | Gratis dentro de la cuota diaria |
| Gmail SMTP | Gratis (contraseña de aplicación) |

La clave de BlueMetal **no se gasta hasta que la pegues** como secreto y lances
una ejecución real. Para probar sin gastar, usa `--offline` en local o
`dry_run` en Actions (aunque `dry_run` sí genera la canción real si hay clave;
para coste cero usa `--offline` en local).

---

## 8. Puesta en marcha rápida

1. Lee [`docs/SECRETS.md`](docs/SECRETS.md) y crea el canal + proyecto de Google
   Cloud + cuenta de BlueMetal.
2. Pega los **7 secretos** y crea la variable `YOUTUBE_PRIVACY=private` en
   GitHub → Settings → Secrets and variables → Actions.
3. Prueba en Actions con `episode_id=ep-01-am`, `dry_run=true` (revisa el
   resumen y el artefacto).
4. Lanza la primera subida real (`episode_id=ep-01-am`, `dry_run=false`) y
   comprueba el correo, YouTube Studio y el commit de `state/published.json`.
5. Deja que los crons diarios hagan el resto. Tras la auditoría, pasa a público
   según §6.

---

## 9. Estructura del repositorio

```
catalog/episodes.json          360 episodios (fechas, títulos, letras, paletas, tags)
state/published.json           estado de publicaciones (v2, se actualiza en Actions)
assets/voice/sp1..sp6.mp3      frases habladas cacheadas (Lumi y Toto)
assets/brand/youtube_avatar.png avatar del canal (1024×1024)
index.html, src/               app Three.js (escena, personajes, coreografía, HUD, timeline)
thumbnail.html                 página de miniatura 3D
public/fonts/                  fuentes locales (Baloo 2, Fredoka, Nunito)
scripts/
  lib/util.mjs                 utilidades, estado, reintentos, catálogo
  lib/browser.mjs              servidor estático + Chrome headless (Playwright)
  generate_catalog.mjs         regenera el catálogo (determinista)
  generate_song.mjs            cliente BlueMetal (POST + sondeo + descarga) / offline
  build_episode.mjs            canción → audio → assets → app Vite
  render_thumbnail.mjs         miniatura JPEG 1280×720
  render_episode.mjs           render por trozos + concat + mux audio
  upload_youtube.mjs           OAuth + videos.insert + miniaturas + estado
  youtube_auth.mjs             asistente local para obtener YOUTUBE_REFRESH_TOKEN
  youtube_release.mjs          cambio masivo de privacidad (videos.update)
  notify.mjs                   correo Gmail por video
  pipeline.mjs                 orquestador completo de una ejecución
  selftest.mjs                 autocomprobación offline (npm test)
  audio/build_audio.py         alineación + voces + SFX + mezcla + master
  audio/align_lyrics.py        faster-whisper + DP difusa + fallback proporcional
  audio/make_voices.py         regenera assets/voice (solo si hace falta)
  audio/requirements.txt       dependencias Python
.github/workflows/
  daily.yml                    crons 11:00 y 20:00 UTC + workflow_dispatch
  release.yml                  liberar videos (privado → público) a mano
docs/SECRETS.md                guía de secretos, OAuth, auditoría, Gmail y pagos
.env.example                   variables locales (copiar a .env, ignorado por git)
```

---

## 10. Variables de entorno y secretos

En GitHub Actions **no se usa `.env`**: los valores llegan como secretos/variables
del repositorio. La lista completa con valores y cómo obtener cada uno está en
[`docs/SECRETS.md`](docs/SECRETS.md):

| Secreto | Obligatorio | Para qué |
|---|---|---|
| `BLUEMETAL_API_KEY` | Sí (canciones reales) | Generar la canción original del episodio |
| `YOUTUBE_CLIENT_ID` | Sí | OAuth YouTube Data API v3 |
| `YOUTUBE_CLIENT_SECRET` | Sí | OAuth YouTube Data API v3 |
| `YOUTUBE_REFRESH_TOKEN` | Sí | Subir videos y miniaturas sin navegador |
| `GMAIL_USER` | Sí (aviso) | Cuenta que envía el correo |
| `GMAIL_APP_PASSWORD` | Sí (aviso) | Contraseña de aplicación de Gmail |
| `MAIL_TO` | Opcional | Destinatario (por defecto `GMAIL_USER`) |

Variable del repositorio: `YOUTUBE_PRIVACY` = `private` (inicial) → `public`
tras la auditoría.

Nunca pongas estas claves en `src/`, `index.html`, `public/`, issues, chats ni
commits. `.gitignore` excluye `.env`, `node_modules/`, `dist/`, `work/`,
`output/` y los assets generados de `public/assets/`.

---

## 11. Autocomprobación y pruebas

```powershell
npm test
```

`scripts/selftest.mjs` comprueba sin red: 360 episodios, 180 días con 2 slots,
títulos/letras únicos, límites de YouTube (título ≤100, descripción ≤5000,
etiquetas ≤500), **cero emoji en textos dibujados en el canvas**, letras
estructuradas (30 versos cantados), paletas/semillas, metadatos de miniatura,
migración/estado v2, presencia de fuentes/voces/scripts y la coreografía +
timeline de los 360 episodios en decenas de instantes (sin NaN, planes de cámara
sin huecos).

Pruebas locales completas sin gastar (con una canción de muestra):

```powershell
node scripts/build_episode.mjs --id ep-01-am --offline --song-file C:\ruta\cancion.wav --model base
node scripts/render_thumbnail.mjs --id ep-01-am --lite
node scripts/render_episode.mjs --id ep-01-am --lite --max-seconds 12 --chunk 6
node scripts/pipeline.mjs --episode-id ep-02-am --dry-run --offline --song-file C:\ruta\cancion.wav --lite --no-whisper --max-seconds 6 --chunk 6
node scripts/upload_youtube.mjs --id ep-01-am --dry-run
node scripts/youtube_release.mjs --privacy public --dry-run
```

`--dry-run` en `pipeline.mjs` renderiza y valida todo (construcción, miniatura,
video, comprobación de metadatos) pero **no sube, no envía correo y no modifica
el estado**.

---

## 12. Notas y limitaciones conocidas

- **La calidad de la canción depende de BlueMetal** (voz cantada + instrumental).
  La petición pide `vocals: "full"`, WAV, 135–172 s, semilla fija y letra
  etiquetada (`[Intro] [Verse 1] [Chorus] …`). Si una generación falla, se
  reintenta (hasta 3 generaciones; las fallidas no se cobran). El tiempo de
  espera por generación es de hasta 15 min.
- **Alineación**: con la letra correcta y modelo `small` la cobertura es alta
  (≈0,94 validada con la canción de muestra). Si la cobertura baja, el sistema
  usa reparto proporcional por secciones: las voces y la canción no se rompen,
  aunque algunas palabras del karaoke pueden ir ligeramente desfasadas.
- **Render en Actions sin GPU**: es la parte más lenta (Chrome + SwiftShader). El
  job tiene 350 min de timeout, trozos de 15 s con 30 min máx. por trozo y 3
  intentos; el render usa `--lite --software`. No lances `count` muy alto en una
  sola ejecución (cada episodio es un render completo).
- **Miniaturas**: si el canal no está verificado para miniaturas personalizadas,
  YouTube rechaza `thumbnails.set`; el video se publica con la miniatura
  automática y el estado lo registra (`thumbnailSet: false`). El JPEG queda en
  el artefacto del workflow; cuando verifiques el canal puedes subirlo a mano
  en YouTube Studio.
- **Cron de GitHub Actions**: puede retrasarse unos minutos en horas punta. Si
  el repositorio está inactivo 60 días, GitHub desactiva los crons programados;
  los commits diarios del estado mantienen la actividad. Puedes comprobar el
  estado en la pestaña Actions.
- **Política de YouTube**: el canal es contenido «hecho para niños»
  (`selfDeclaredMadeForKids: true`). No hay comentarios ni anuncios
  personalizados; la configuración del canal debe ser infantil. Revisa las
  políticas de YouTube Kids antes de cambiar la privacidad a pública.
- **Derechos**: letras, canciones (generadas con BlueMetal), personajes,
  animaciones y miniaturas son originales de este proyecto. No se usan marcas,
  personajes ni canciones existentes.
- **Coste de BlueMetal**: el precio indicado ($4/1000 canciones) es el de
  referencia del panel; el generador guarda el `costUsd` que declara la API en
  cada respuesta (`usage.amount_usd`). Si el panel cambia el precio o el saldo se
  agota, la API responde con error (401/402/403) y el episodio NO se marca como
  publicado; el siguiente cron lo reintenta.
