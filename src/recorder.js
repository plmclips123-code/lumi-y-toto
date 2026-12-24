/**
 * In-browser video capture: canvas.captureStream(30 fps) + the clean audio
 * stream tapped from the Web Audio graph, muxed by MediaRecorder into WebM.
 */
export function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}

export function extensionForMime(mime) {
  return mime && mime.includes('mp4') ? 'mp4' : 'webm';
}

export class CanvasRecorder {
  constructor({ canvas, audioStream, fps = 30, videoBitsPerSecond = 7_000_000, onProgress = null, onDone = null, onError = null }) {
    this.canvas = canvas;
    this.audioStream = audioStream;
    this.fps = fps;
    this.videoBitsPerSecond = videoBitsPerSecond;
    this.onProgress = onProgress;
    this.onDone = onDone;
    this.onError = onError;
    this.recorder = null;
    this.chunks = [];
    this.stream = null;
    this.active = false;
    this.mime = null;
  }

  static isSupported() {
    return typeof MediaRecorder !== 'undefined' && pickRecorderMime() !== null && typeof HTMLCanvasElement !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
  }

  start() {
    if (this.active) return false;
    const mime = pickRecorderMime();
    if (!mime) throw new Error('MediaRecorder no está disponible en este navegador.');
    this.mime = mime;
    const stream = this.canvas.captureStream(this.fps);
    if (this.audioStream) {
      for (const track of this.audioStream.getAudioTracks()) stream.addTrack(track);
    }
    this.stream = stream;
    this.chunks = [];
    const rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: this.videoBitsPerSecond,
      audioBitsPerSecond: 192000,
    });
    this.recorder = rec;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    rec.onerror = (e) => {
      this.active = false;
      this.onError?.(e.error || new Error('Error de grabación'));
    };
    rec.onstop = () => {
      this.active = false;
      const blob = new Blob(this.chunks, { type: mime.split(';')[0] });
      // stop only our video track; audio track belongs to the shared graph
      try {
        for (const t of stream.getVideoTracks()) t.stop();
      } catch { /* ignore */ }
      this.onDone?.(blob, extensionForMime(mime));
    };
    // Emit chunks periodically so long recordings are safe.
    rec.start(1000);
    this.active = true;
    return true;
  }

  stop() {
    if (this.recorder && this.active) {
      try { this.recorder.stop(); } catch { /* ignore */ }
    }
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
