/**
 * AudioEngine — plays the mastered mix through an HTMLAudioElement routed
 * through the Web Audio API so we can (a) control volume smoothly, and
 * (b) tap a clean MediaStreamDestination for in-browser WebM recording.
 */
export class AudioEngine {
  constructor(url, { volume = 0.85 } = {}) {
    this.url = url;
    this.volume = volume;
    this.muted = false;
    this.ctx = null;
    this.source = null;
    this.speakerGain = null;
    this.recDest = null;
    this.error = null;
    this.ready = false;
    this._pendingSeek = null;

    const el = new Audio();
    el.preload = 'auto';
    el.src = url;
    this.el = el;
    this.loadPromise = new Promise((resolve) => {
      const done = () => {
        if (this.ready) return;
        this.ready = true;
        resolve(true);
      };
      el.addEventListener('canplaythrough', done, { once: true });
      el.addEventListener('loadeddata', done, { once: true });
      el.addEventListener('canplay', done, { once: true });
      el.addEventListener('error', () => {
        this.error = el.error?.message || 'No se pudo cargar el audio';
        resolve(false);
      }, { once: true });
      // Safety timeout so the UI never hangs on loading.
      setTimeout(done, 9000);
    });
  }

  async ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.source = this.ctx.createMediaElementSource(this.el);
      this.speakerGain = this.ctx.createGain();
      this.recDest = this.ctx.createMediaStreamDestination();
      this.source.connect(this.speakerGain);
      this.speakerGain.connect(this.ctx.destination);
      this.source.connect(this.recDest);
      this._applyGain(true);
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* ignore */ }
    }
    return this.ctx;
  }

  _applyGain(immediate = false) {
    if (!this.speakerGain || !this.ctx) return;
    const target = this.muted ? 0 : Math.pow(Math.max(0, Math.min(1, this.volume)), 1.35);
    const now = this.ctx.currentTime;
    if (immediate) {
      this.speakerGain.gain.cancelScheduledValues(now);
      this.speakerGain.gain.setValueAtTime(target, now);
    } else {
      this.speakerGain.gain.setTargetAtTime(target, now, 0.025);
    }
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this._applyGain();
  }

  setMuted(muted) {
    this.muted = !!muted;
    this._applyGain();
  }

  async play() {
    await this.ensureContext();
    try {
      const p = this.el.play();
      if (p && p.then) await p;
      return true;
    } catch (err) {
      this.error = err?.message || String(err);
      return false;
    }
  }

  pause() {
    try { this.el.pause(); } catch { /* ignore */ }
  }

  seek(t) {
    const target = Math.max(0, Math.min(this.el.duration || 1e9, t));
    if (this.ready) {
      try { this.el.currentTime = target; } catch { this._pendingSeek = target; }
    } else {
      this._pendingSeek = target;
    }
  }

  get currentTime() {
    return this.el.currentTime || 0;
  }

  get paused() {
    return this.el.paused;
  }

  get ended() {
    return this.el.ended;
  }

  getRecordingStream() {
    return this.recDest ? this.recDest.stream : null;
  }
}
