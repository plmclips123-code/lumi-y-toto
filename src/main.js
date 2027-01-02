import { World } from './scenes/world.js';
import { Hud } from './hud.js';
import { Timeline } from './timeline.js';
import { AudioEngine } from './audio.js';
import { Lumi } from './characters/lumi.js';
import { Toto } from './characters/toto.js';
import { Tortuga } from './characters/tortuga.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = (s) => {
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const CHIP_LABEL = {
  intro: 'Intro',
  verse1: 'Verso 1',
  chorus1: 'Coro 1',
  verse2: 'Verso 2',
  chorus2: 'Coro 2',
  bridge: 'Puente',
  chorus3: 'Coro final',
  outro: 'Outro',
};

const params = new URLSearchParams(location.search);
const RENDER_MODE = params.get('render') === '1';
const LITE = params.get('lite') === '1';

if (RENDER_MODE) {
  document.documentElement.classList.add('render-mode');
  const st = document.createElement('style');
  st.textContent = `
    html.render-mode, html.render-mode body { background:#fff !important; overflow:hidden !important; }
    html.render-mode .page-bg, html.render-mode .topbar, html.render-mode .controls, html.render-mode .info-strip,
    html.render-mode .footer, html.render-mode .loading-screen, html.render-mode .big-play, html.render-mode .stage-gloss,
    html.render-mode .stage-flash, html.render-mode .recording-pill, html.render-mode .modal, html.render-mode .toast { display:none !important; }
    html.render-mode .app { width:1280px !important; height:720px !important; padding:0 !important; margin:0 !important; max-width:none !important; }
    html.render-mode .stage-column { margin:0 !important; display:block !important; }
    html.render-mode .stage-card, html.render-mode .stage-frame { margin:0 !important; padding:0 !important; border:0 !important; border-radius:0 !important; background:#000 !important; box-shadow:none !important; width:1280px !important; height:720px !important; overflow:hidden !important; }
    html.render-mode .stage { width:1280px !important; height:720px !important; aspect-ratio:auto !important; border-radius:0 !important; }
    html.render-mode #scene-canvas { width:1280px !important; height:720px !important; display:block !important; border-radius:0 !important; }
  `;
  document.head.appendChild(st);
}

async function loadMeta() {
  const res = await fetch('/assets/song.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('No se pudo cargar song.json');
  return res.json();
}

async function boot() {
  const meta = await loadMeta();

  if (!RENDER_MODE) {
    const ld = $('loading-detail');
    if (ld) ld.textContent = 'Cargando canción, personajes y escenarios…';
  }

  // Fuentes redondeadas listas para el texto dibujado en canvas (subtítulos / título).
  if (document.fonts && document.fonts.load) {
    try {
      await Promise.all([
        document.fonts.load('700 62px Fredoka'),
        document.fonts.load('600 30px Fredoka'),
        document.fonts.load('800 126px "Baloo 2"'),
        document.fonts.load('700 30px Nunito'),
      ]);
    } catch { /* las fuentes tienen respaldo del sistema */ }
    try { await document.fonts.ready; } catch { /* ignore */ }
  }

  const canvas = $('scene-canvas');
  canvas.width = 1280;
  canvas.height = 720;

  const world = new World(canvas, { theme: meta.theme, seed: meta.seed, lite: LITE });
  const lumi = new Lumi();
  const toto = new Toto();
  world.scene.add(lumi.root, toto.root);

  // Tortuga aparece solo en episodios de tortugas
  let tortuga = null;
  if (meta.topic === 'tortuga') {
    tortuga = new Tortuga();
    world.scene.add(tortuga.root);
  }

  const hud = new Hud(meta);
  await hud.prepare();
  const timeline = new Timeline(meta);
  const duration = meta.duration;

  function renderAt(time) {
    const t = clamp(time, 0, duration);
    const st = timeline.evaluate(t);
    world.update(t, st);
    lumi.update(t, st.lumi);
    toto.update(t, st.toto);
    if (tortuga) tortuga.update(t, st.tortuga ?? {});
    hud.update(t, st);
    world.render(hud);
    return st;
  }

  renderAt(0);

  // Ganchos de automatización para el renderizador offline y depuración.
  window.__render = {
    duration,
    fps: 30,
    lite: LITE,
    shotTimes: timeline.shotTimes(),
    renderFrame(t) {
      renderAt(t);
      return true;
    },
    captureFrame(t, quality = 0.9) {
      renderAt(t);
      return canvas.toDataURL('image/jpeg', quality);
    },
    captureFrames(t0, count, step, quality = 0.9) {
      const out = new Array(count);
      for (let i = 0; i < count; i++) {
        renderAt(t0 + i * step);
        out[i] = canvas.toDataURL('image/jpeg', quality);
      }
      return out;
    },
    snap(t) {
      renderAt(t);
      return canvas.toDataURL('image/png');
    },
  };

  if (RENDER_MODE) {
    window.__app = { meta, timeline, world, lumi, toto, tortuga, hud, renderAt };
    window.__renderReady = true;
    return;
  }

  /* ------------------------------------------------------------------ */
  /*  Interfaz (app en vivo)                                             */
  /* ------------------------------------------------------------------ */
  const el = {
    loading: $('loading-screen'),
    loadingDetail: $('loading-detail'),
    bigPlay: $('big-play'),
    btnPlay: $('btn-play'),
    iconPlay: $('icon-play'),
    iconPause: $('icon-pause'),
    labelPlay: $('label-play'),
    btnRestart: $('btn-restart'),
    timeCurrent: $('time-current'),
    timeTotal: $('time-total'),
    progressTrack: $('progress-track'),
    progressFill: $('progress-fill'),
    progressThumb: $('progress-thumb'),
    progressChapters: $('progress-chapters'),
    btnMute: $('btn-mute'),
    iconVolume: $('icon-volume'),
    iconMuted: $('icon-muted'),
    volumeRange: $('volume-range'),
    sectionNow: $('section-now'),
    chapterChips: $('chapter-chips'),
    stageFlash: $('stage-flash'),
    stage: $('stage'),
    canvas,
  };

  // Textos de la página a partir del episodio
  document.title = `${meta.videoTitle || meta.title} · Lumi y Toto`;
  if ($('brand-eyebrow')) $('brand-eyebrow').textContent = `Video musical infantil original · ${fmt(Math.ceil(duration))}`;
  if ($('brand-title')) $('brand-title').textContent = meta.title || 'Lumi y Toto';
  if ($('now-title')) $('now-title').textContent = meta.title || 'Lumi y Toto';
  if ($('fact-bpm')) $('fact-bpm').textContent = `${Math.round(meta.bpm || 118)} BPM · ${meta.theme?.mood || 'alegre'}`;

  const audio = new AudioEngine(meta.audio?.src || '/assets/final_mix.mp3', { volume: Number(el.volumeRange.value || 85) / 100 });

  const state = {
    t: 0,
    playing: false,
    ended: false,
    dirty: true,
    lastNow: performance.now(),
    fallbackT: 0,
    sectionId: null,
    dragging: false,
  };

  el.timeTotal.textContent = fmt(Math.ceil(duration));
  el.progressTrack.setAttribute('aria-valuemax', String(Math.round(duration)));

  // Capítulos (chips + marcas del progreso)
  const chips = new Map();
  for (const s of meta.sections) {
    const span = document.createElement('span');
    span.style.flex = `${Math.max(0.01, s.end - s.start)} 1 0%`;
    el.progressChapters.appendChild(span);

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chapter-chip';
    chip.setAttribute('role', 'listitem');
    chip.dataset.section = s.id;
    chip.title = `${s.label} · ${fmt(s.start)}`;
    const dot = document.createElement('span');
    dot.className = 'chip-dot';
    chip.appendChild(dot);
    chip.appendChild(document.createTextNode(CHIP_LABEL[s.id] ?? s.label));
    chip.addEventListener('click', () => {
      seekTo(s.start, false);
      if (!state.playing && state.t > 0.01) play();
    });
    el.chapterChips.appendChild(chip);
    chips.set(s.id, chip);
  }

  function updatePlayButtons() {
    el.iconPlay.hidden = state.playing;
    el.iconPause.hidden = !state.playing;
    el.labelPlay.textContent = state.playing ? 'Pausar' : state.ended ? 'Reproducir de nuevo' : 'Reproducir';
    el.btnPlay.setAttribute('aria-label', state.playing ? 'Pausar' : 'Reproducir');
    const showBig = !state.playing && (state.ended || state.t < 0.08);
    el.bigPlay.classList.toggle('is-hidden', !showBig);
  }

  function updateUI(t, force = false) {
    const pct = clamp(t / duration, 0, 1) * 100;
    el.progressFill.style.width = `${pct}%`;
    el.progressThumb.style.left = `${pct}%`;
    el.timeCurrent.textContent = fmt(t);
    if (!state.dragging) el.progressTrack.setAttribute('aria-valuenow', String(Math.round(t)));
    const sec = timeline.sectionAt(t);
    if (force || sec.id !== state.sectionId) {
      state.sectionId = sec.id;
      el.sectionNow.textContent = sec.label;
      for (const [id, chip] of chips) chip.classList.toggle('is-active', id === sec.id);
      document.body.dataset.section = sec.id;
    }
  }

  function flashStage() {
    if (!el.stageFlash) return;
    el.stageFlash.classList.remove('is-on');
    void el.stageFlash.offsetWidth;
    el.stageFlash.classList.add('is-on');
  }

  async function play() {
    if (state.playing) return;
    if (state.t >= duration - 0.06) {
      state.t = 0;
      state.fallbackT = 0;
      audio.seek(0);
    }
    state.ended = false;
    state.playing = true;
    state.lastNow = performance.now();
    state.fallbackT = state.t;
    const ok = await audio.play();
    if (!ok) console.warn('No se pudo iniciar el audio:', audio.error);
    state.lastNow = performance.now();
    updatePlayButtons();
  }

  function pause() {
    if (!state.playing) return;
    state.playing = false;
    audio.pause();
    updatePlayButtons();
  }

  function togglePlay() {
    if (state.playing) pause();
    else play();
  }

  function seekTo(t, silent = false) {
    t = clamp(t, 0, duration);
    state.t = t;
    state.fallbackT = t;
    state.ended = false;
    state.dirty = true;
    audio.seek(t);
    if (!silent) {
      renderAt(t);
      updateUI(t, true);
      updatePlayButtons();
    }
  }

  function onTimelineEnded() {
    state.playing = false;
    state.ended = true;
    state.t = duration;
    audio.pause();
    renderAt(duration);
    updateUI(duration, true);
    updatePlayButtons();
  }

  /* ------------------------------ Controles ------------------------------ */
  el.bigPlay.addEventListener('click', () => { play(); });
  el.btnPlay.addEventListener('click', togglePlay);
  el.btnRestart.addEventListener('click', () => {
    seekTo(0, true);
    renderAt(0);
    updateUI(0, true);
    if (!state.playing) play();
    else { audio.seek(0); state.lastNow = performance.now(); state.fallbackT = 0; }
    flashStage();
  });
  el.canvas.addEventListener('click', () => { togglePlay(); });

  // Arrastrar la barra de progreso
  const trackTime = (clientX) => {
    const r = el.progressTrack.getBoundingClientRect();
    const p = clamp((clientX - r.left) / r.width, 0, 1);
    return p * duration;
  };
  el.progressTrack.addEventListener('pointerdown', (e) => {
    state.dragging = true;
    el.progressTrack.classList.add('is-dragging');
    try { el.progressTrack.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const t = trackTime(e.clientX);
    state.t = t;
    state.fallbackT = t;
    renderAt(t);
    updateUI(t, true);
  });
  el.progressTrack.addEventListener('pointermove', (e) => {
    if (!state.dragging) return;
    const t = trackTime(e.clientX);
    state.t = t;
    state.fallbackT = t;
    el.progressTrack.setAttribute('aria-valuenow', String(Math.round(t)));
    updateUI(t);
    renderAt(t);
  });
  const endDrag = (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    el.progressTrack.classList.remove('is-dragging');
    const t = trackTime(e.clientX);
    seekTo(t, true);
    renderAt(state.t);
    updateUI(state.t, true);
  };
  el.progressTrack.addEventListener('pointerup', endDrag);
  el.progressTrack.addEventListener('pointercancel', endDrag);
  el.progressTrack.addEventListener('keydown', (e) => {
    let dt = 0;
    if (e.key === 'ArrowRight') dt = 5;
    else if (e.key === 'ArrowLeft') dt = -5;
    else if (e.key === 'Home') dt = -duration;
    else if (e.key === 'End') dt = duration;
    if (dt !== 0) {
      e.preventDefault();
      seekTo(state.t + dt, false);
    }
  });

  // Volumen y silencio
  function updateMuteUI() {
    el.iconVolume.hidden = audio.muted;
    el.iconMuted.hidden = !audio.muted;
    el.btnMute.title = audio.muted ? 'Activar sonido' : 'Silenciar';
    el.btnMute.setAttribute('aria-label', audio.muted ? 'Activar sonido' : 'Silenciar');
    el.btnMute.classList.toggle('is-muted', audio.muted);
  }
  el.volumeRange.addEventListener('input', () => {
    const v = Number(el.volumeRange.value) / 100;
    audio.setVolume(v);
    if (audio.muted && v > 0) audio.setMuted(false);
    updateMuteUI();
  });
  el.btnMute.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    updateMuteUI();
  });
  updateMuteUI();

  // Atajos de teclado
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'Space') {
      if (tag === 'BUTTON' && e.target !== el.canvas) return;
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowRight' && !state.dragging) {
      e.preventDefault();
      seekTo(state.t + 5, false);
    } else if (e.key === 'ArrowLeft' && !state.dragging) {
      e.preventDefault();
      seekTo(state.t - 5, false);
    } else if (e.key.toLowerCase() === 'm') {
      audio.setMuted(!audio.muted);
      updateMuteUI();
    }
  });

  /* ------------------------------ Bucle principal ------------------------------ */
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.12, Math.max(0, (now - state.lastNow) / 1000));
    state.lastNow = now;

    if (state.playing) {
      let t;
      if (audio.ready && !audio.paused) {
        t = audio.currentTime;
      } else {
        state.fallbackT += dt;
        t = state.fallbackT;
      }
      if (t >= duration - 0.03) {
        onTimelineEnded();
        return;
      }
      state.t = t;
      renderAt(t);
      updateUI(t);
    } else if (state.dirty) {
      state.dirty = false;
      renderAt(state.t);
      updateUI(state.t, true);
    }
  }

  /* ------------------------------ Fin del arranque ------------------------------ */
  const loaded = await audio.loadPromise;
  if (!loaded) {
    console.warn('Audio no disponible, usando reloj local:', audio.error);
    if (el.loadingDetail) el.loadingDetail.textContent = 'No se pudo cargar el audio; la animación continuará sin sonido.';
  }
  updateUI(0, true);
  updatePlayButtons();
  el.loading.classList.add('is-hidden');
  el.bigPlay.classList.remove('is-hidden');
  state.lastNow = performance.now();
  requestAnimationFrame(tick);

  window.__app = { meta, timeline, world, lumi, toto, hud, audio, state, renderAt, play, pause, seekTo, togglePlay };
}

boot().catch((err) => {
  console.error(err);
  const d = document.getElementById('loading-detail');
  if (d) d.textContent = 'Error al cargar la app: ' + (err?.message || err);
  window.__bootError = String(err?.stack || err);
});
