# Secretos y puesta en marcha — Lumi y Toto

Todo lo que hay que pegar en GitHub está en **una sola pantalla**:
`github.com/plmclips123-code/lumi-y-toto` → **Settings → Secrets and variables → Actions**.

El repositorio ya está terminado: el catálogo de 360 episodios (2 videos/día durante
6 meses), el generador de audio, la app 3D, las miniaturas, el renderizador, la
subida a YouTube, el correo y los workflows están en `main`. **No se gasta nada
hasta que pegues las claves y lances una ejecución real.**

---

## 1. Tabla de secretos (pégalos como *Repository secrets*)

| Nombre | ¿Obligatorio? | Valor / ejemplo | Dónde se obtiene |
|---|---|---|---|
| `BLUEMETAL_API_KEY` | Sí (para canciones reales) | La API key que copias del panel de BlueMetal | Panel de BlueMetal tras pagar el saldo |
| `YOUTUBE_CLIENT_ID` | Sí | `1234567890-abc123.apps.googleusercontent.com` | Google Cloud Console → cliente OAuth |
| `YOUTUBE_CLIENT_SECRET` | Sí | `GOCSPX-xxxxxxxxxxxx` | Google Cloud Console → cliente OAuth |
| `YOUTUBE_REFRESH_TOKEN` | Sí | `1//0gxxxxxxxx…` | `node scripts/youtube_auth.mjs` en tu PC (una sola vez) |
| `GMAIL_USER` | Sí (para el aviso) | `canal.lumiytoto@gmail.com` | La cuenta de Gmail que envía |
| `GMAIL_APP_PASSWORD` | Sí (para el aviso) | `abcd efgh ijkl mnop` (16 caracteres) | myaccount.google.com/apppasswords |
| `MAIL_TO` | Opcional | `tucorreo@gmail.com` | A dónde llega el aviso. Si se omite, llega a `GMAIL_USER` |

Y en la pestaña **Variables** (no secretas):

| Nombre | Valor inicial | Cuándo cambiarla |
|---|---|---|
| `YOUTUBE_PRIVACY` | `private` | Cámbiala a `public` **solo después** de que YouTube apruebe la auditoría del proyecto (ver §4) |

> Si `YOUTUBE_PRIVACY` no existe, el pipeline usa `private`. Valores permitidos:
> `private`, `unlisted`, `public`. Un valor inválido detiene la ejecución en rojo
> con un mensaje claro.

**Nunca** pongas estas claves en `index.html`, `src/`, `public/` ni en un commit:
el navegador solo descarga la app estática y no llama a ninguna API. Los workflows
las leen de `secrets.*` y las pasan como variables de entorno del runner.

---

## 2. BlueMetal Music API — pagar solo cuando vayas a empezar

Cada episodio lleva su propia canción original (voz cantada + instrumental) con
la letra del catálogo. Se genera en el momento de la primera subida de cada
episodio y se reutiliza si existe.

1. Entra en <https://bluemetal.ai> y crea tu cuenta / inicia sesión.
2. Recarga saldo: **$4 por 1000 canciones** (≈ $0.004 por canción).
   - 1 canción de prueba ≈ **$0.004**.
   - Un mes (60 videos) ≈ **$0.24**.
   - Los 6 meses completos (360 videos) ≈ **$1.44**.
   - Según BlueMetal, las generaciones **fallidas no se cobran**.
3. Crea una **API key** en el panel de BlueMetal y cópiala.
4. Pégala en GitHub como secreto `BLUEMETAL_API_KEY`.
5. (Opcional, en tu PC) prueba una canción real antes de tocar GitHub:
   ```powershell
   # .env local (ignorado por git) con BLUEMETAL_API_KEY=...
   node scripts/generate_song.mjs --id ep-01-am
   ```

Si `BLUEMETAL_API_KEY` falta, la ejecución real falla con un mensaje explícito y
**no** marca el episodio como publicado. Los videos ya subidos no se vuelven a
generar.

> El precio y el saldo son los que muestre tu panel de BlueMetal; el generador
> guarda en `state/published.json` el coste declarado (`costUsd`) de cada canción.

---

## 3. YouTube: proyecto de Google Cloud + OAuth (una sola vez)

1. Entra en <https://console.cloud.google.com> con la cuenta de Google dueña del
   canal y crea un proyecto, por ejemplo **“Lumi y Toto”**.
2. **APIs y servicios → Biblioteca** → busca **YouTube Data API v3** → **Habilitar**.
3. **Google Auth Platform / Pantalla de consentimiento OAuth**:
   - Nombre de la app: `Lumi y Toto`; correo de asistencia: tu correo.
   - Tipo de usuario: **Externo** (o Interno si usas Google Workspace).
   - **Público / Usuarios de prueba**: añade la cuenta de Google del canal como
     usuario de prueba mientras la app esté en “Prueba”.
   - **Permisos (Scopes)**: añade `https://www.googleapis.com/auth/youtube`
     (el mismo que pide `scripts/youtube_auth.mjs`: subir videos, poner
     miniaturas y cambiar la privacidad).
4. **Credenciales → Crear credenciales → ID de cliente OAuth**:
   - Tipo: **Aplicación de escritorio** (recomendado), o **Aplicación web** con
     el redirect URI `http://127.0.0.1:43111/oauth2callback` añadido.
   - Copia **Client ID** y **Client secret**.
5. **Publica la app OAuth en “Producción”** (Google Auth Platform → Público →
   “Publicar aplicación”). Es importante:
   - En modo **“Prueba”**, Google caduca el *refresh token* a los **7 días** y el
     canal dejaría de subir en silencio hasta que lo renueves.
   - En **“Producción”** el refresh token no caduca. Mientras la app no esté
     verificada por Google verás el aviso “Google no ha verificado esta
     aplicación”: es normal, pulsa **Configuración avanzada → Ir a Lumi y Toto
     (no seguro) → Permitir**. Para uso personal con tu propio canal es
     aceptable; si Google te pide verificación, responde su formulario.
6. Obtén el refresh token **en tu PC** (no en GitHub Actions):
   ```powershell
   # .env local con YOUTUBE_CLIENT_ID=... y YOUTUBE_CLIENT_SECRET=...
   node scripts/youtube_auth.mjs
   # Se abre el navegador; acepta todos los permisos.
   # Al final imprime:  YOUTUBE_REFRESH_TOKEN=1//0g...
   ```
   Comprueba que el script muestra el nombre del canal correcto. Si usas
   `--manual`, pega en la terminal la URL de vuelta; con `--from-url "<url>"`
   puedes canjear directamente una URL de callback.
7. Copia esa línea `YOUTUBE_REFRESH_TOKEN=…` como secreto `YOUTUBE_REFRESH_TOKEN`
   en GitHub. **No lo pegues en ningún chat ni lo subas al repo.**

### Canal de YouTube (antes de la primera subida)

- Crea el canal **“Lumi y Toto – Canciones Infantiles”** con el handle
  **`@LumiyToto`** (el handle se elige en YouTube Studio → Personalización →
  Perfil básico).
- Sube como avatar `assets/brand/youtube_avatar.png` (1024×1024).
- En YouTube Studio → Configuración → **Canal → Configuración avanzada**, y en
  “Público” del canal, márcalo como **contenido para niños** (el canal es
  infantil; además cada video se sube con `selfDeclaredMadeForKids: true`).
- Verifica el canal por teléfono si YouTube lo pide para funciones como las
  miniaturas personalizadas.

---

## 4. Auditoría de la API de YouTube y privacidad de los videos

- **Los proyectos nuevos de la API de YouTube no verificados (sin auditoría)
  solo pueden subir videos que quedan en privado.** Aunque se pida `public`, la
  API los deja privados hasta superar la auditoría. Por eso el pipeline sube
  todo como **`private`** mientras tanto (y el correo te avisa de cada subida
  con su enlace de YouTube Studio para revisarla).
- Cuando quieras hacerlos públicos, envía el formulario de auditoría de la API
  de YouTube (**“YouTube API Services - Audit and Quota Extension”**,
  <https://support.google.com/youtube/contact/yt_api_form>) desde la cuenta del
  canal, explicando que es un canal infantil con contenido original generado y
  subido automáticamente. Suelen pedir detalles del proyecto y una descripción
  del uso de la API.
- **Tras la aprobación**:
  1. En GitHub → Settings → Secrets and variables → Actions → **Variables**,
     edita `YOUTUBE_PRIVACY` y pon `public`.
  2. Ve a **Actions → “Liberar videos (privado → público)” → Run workflow**,
     `privacy = public` (puedes probar antes con `dry_run = true`). Cambia los
     videos ya subidos a público y actualiza el estado.
  3. Los videos nuevos ya se subirán públicos.
- **Cuota**: 10 000 unidades/día por defecto. Cada `videos.insert` cuesta
  ~1600; dos subidas/día (3200) más miniaturas y cambios de privacidad quedan
  muy por debajo. No crees varios proyectos para saltarte la cuota.
- Si el canal aún no está verificado para miniaturas personalizadas, YouTube
  puede rechazar `thumbnails.set` (403). **No es un fallo del pipeline**: el
  video se publica con su miniatura automática, el estado lo anota
  (`thumbnailSet: false`) y el correo lo indica. El JPEG de la miniatura queda
  como artefacto del workflow: cuando el canal esté verificado, puedes subirla a
  mano en YouTube Studio (o aplicar `thumbnails.set` con tus credenciales).

---

## 5. Gmail: aviso por cada video subido

1. Activa la **verificación en dos pasos** en la cuenta de Gmail que enviará los
   avisos.
2. Entra en <https://myaccount.google.com/apppasswords>, crea una contraseña de
   aplicación llamada `Lumi y Toto` y copia los **16 caracteres**.
3. En GitHub:
   - `GMAIL_USER` = la cuenta de Gmail (p. ej. `canal.lumiytoto@gmail.com`).
   - `GMAIL_APP_PASSWORD` = la contraseña de aplicación (las espacios se quitan
     solos; no uses la contraseña normal de la cuenta).
   - `MAIL_TO` = destinatario (opcional; si no existe, se envía a `GMAIL_USER`).
4. Cada video publicado dispara un correo con título, enlace, ID, privacidad,
   episodio, fecha programada, duración, coste y la miniatura adjunta.
   - Si faltan las variables, el aviso **no** rompe la subida: el episodio queda
     en `pendingEmails` y se envía en la siguiente ejecución cuando configures
     el correo.
   - Si Gmail falla por red, el aviso queda pendiente y se reintenta en la
     siguiente ejecución (tres intentos por ejecución, puertos 465 y 587).

---

## 6. Puesta en marcha recomendada (orden exacto)

1. Crea el canal de YouTube con su avatar (§3).
2. Pega los 7 secretos y la variable `YOUTUBE_PRIVACY=private` (§1–§5).
3. **Prueba de principio a fin (≈ $0.004)**: en Actions → “Publicar videos
   diarios” → `Run workflow` con `episode_id = ep-01-am` y `dry_run = true`.
   Genera la canción real con BlueMetal (4 milésimas de dólar), el audio, el
   video y la miniatura, pero **no sube nada, no manda correo y no toca el
   estado**. Si quieres coste cero, prueba primero en tu PC con `--offline`
   (ver README).
4. **Primera subida real**: `Run workflow` con `episode_id = ep-01-am` y
   `dry_run = false`. Revisa el correo, YouTube Studio (el video estará
   privado) y que `state/published.json` se haya actualizado en el repo.
5. A partir de ahí, los dos cron diarios (11:00 y 20:00 UTC) cogen solos el
   siguiente episodio pendiente. No hay que hacer nada más.
6. Tras la auditoría de YouTube: variable `YOUTUBE_PRIVACY=public` y workflow
   “Liberar videos”.

---

## 7. Seguridad

- `.env`, `node_modules/`, `dist/`, `work/`, `output/` y los assets generados
  (`public/assets/song.json`, `final_mix.*`, `episode.json`, `thumb.json`) están
  en `.gitignore`: nunca se suben al repositorio.
- El workflow solo tiene permiso `contents: write` para guardar
  `state/published.json` con el `GITHUB_TOKEN` integrado.
- Si alguna clave se filtra, revócala y crea otra: BlueMetal → API keys; Google
  Cloud → elimina el cliente OAuth; Gmail → elimina la contraseña de aplicación.
  Para YouTube tendrás que repetir `youtube_auth.mjs` tras crear el cliente nuevo.
