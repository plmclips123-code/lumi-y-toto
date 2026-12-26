import * as THREE from 'three';

const W = 1280;
const H = 720;
const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutBack = (x, s = 1.70158) => {
  const t = clamp(x, 0, 1) - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
};
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);

function hexOf(value, fallback = '#ff6f91') {
  const s = String(value ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : /^#[0-9a-fA-F]{3}$/.test(s) ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : fallback;
}
function mixHex(a, b, k = 0.5) {
  const A = hexOf(a), B = hexOf(b);
  const ch = (h, sh) => parseInt(h.slice(1 + sh, 3 + sh), 16);
  const m = (sh) => Math.round(ch(A, sh) + (ch(B, sh) - ch(A, sh)) * k).toString(16).padStart(2, '0');
  return `#${m(0)}${m(2)}${m(4)}`;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasPlane(w, h, pxW, pxH) {
  const canvas = makeCanvas(pxW, pxH);
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.frustumCulled = false;
  return { canvas, ctx, tex, mat, mesh };
}

const SPEAKER = {
  lumi: { name: 'Lumi', color: '#ff6f91' },
  toto: { name: 'Toto', color: '#26b6ad' },
  both: { name: '♪ Lumi y Toto', color: '#3f8fe0' },
};

/**
 * HUD dibujado en WebGL (pase ortográfico) para que los subtítulos karaoke, el
 * rótulo del título, los números del conteo, el "¡CLAC!", el hielo, la
 * transición y la tarjeta final queden grabados en el canvas.
 *
 * Todo el texto y la paleta vienen de `meta` (song.json) para que cada
 * episodio tenga su propio título, colores y texto de cierre.
 */
export class Hud {
  constructor(meta) {
    this.meta = meta;
    this.theme = meta.theme ?? {};
    const bubbles = Array.isArray(this.theme.bubbles) && this.theme.bubbles.length >= 4
      ? this.theme.bubbles.map((c) => hexOf(c))
      : ['#ff6f91', '#ffab2e', '#1fb5ad', '#8b6ff0', '#3f93e6', '#ff8a5c'];
    this.accent = hexOf(this.theme.accent, bubbles[0]);
    this.ink = hexOf(this.theme.ink, '#4a1f57');
    this.palette = {
      accent: this.accent,
      ink: this.ink,
      bubbles,
      // colores vivos para letras y burbujas
      title: [this.accent, ...bubbles],
    };

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 20);
    this.camera.position.z = 5;

    // --- subtítulos ---
    this.sub = canvasPlane(16, 2.1, 1280, 168);
    this.sub.mesh.position.set(0, -3.24, 0);
    this.sub.mesh.renderOrder = 2;
    this.scene.add(this.sub.mesh);

    // --- rótulo del título ---
    this.title = canvasPlane(14.2, 3.6, 1420, 360);
    this.title.mesh.position.set(0, 2.72, 0);
    this.title.mesh.renderOrder = 3;
    this.scene.add(this.title.mesh);

    // --- burbujas del conteo ---
    this.count = canvasPlane(12.8, 3.2, 1024, 256);
    this.count.mesh.position.set(0, 2.62, 0);
    this.count.mesh.renderOrder = 4;
    this.scene.add(this.count.mesh);

    // --- explosión de palmada ---
    this.clap = canvasPlane(5.4, 2.7, 540, 270);
    this.clap.mesh.position.set(3.55, 2.45, 0);
    this.clap.mesh.renderOrder = 5;
    this.scene.add(this.clap.mesh);

    // --- congelación / transición (pantalla completa) ---
    this.fx = canvasPlane(16, 9, 1280, 720);
    this.fx.mesh.position.set(0, 0, 0);
    this.fx.mesh.renderOrder = 6;
    this.scene.add(this.fx.mesh);

    // --- cortinilla (pantalla completa, sobre subtítulos) ---
    this.wipe = canvasPlane(16, 9, 1280, 720);
    this.wipe.mesh.position.set(0, 0, 0);
    this.wipe.mesh.renderOrder = 7;
    this.scene.add(this.wipe.mesh);

    // --- tarjeta final (pantalla completa) ---
    this.end = canvasPlane(16, 9, 1280, 720);
    this.end.mesh.position.set(0, 0, 0);
    this.end.mesh.renderOrder = 8;
    this.scene.add(this.end.mesh);

    // --- fundido final ---
    this.fade = canvasPlane(16, 9, 8, 8);
    this.fade.mesh.position.set(0, 0, 0);
    this.fade.mesh.renderOrder = 9;
    this.fade.ctx.fillStyle = '#fff4e8';
    this.fade.ctx.fillRect(0, 0, 8, 8);
    this.fade.tex.needsUpdate = true;
    this.scene.add(this.fade.mesh);

    this._lastLine = null;
    this._lastSubT = -1;
    this._lastCountState = '';
    this._lastClapIdx = -1;
    this.events = meta.events ?? {};
    this._countGroups = this._buildCountGroups(meta);
    this._clapTimes = this.events.claps ?? [];
    this._textsReady = false;
    // Icono animado sobre la palabra activa del subtítulo
    this._iconWordIdx = -1;
    this._iconT = 0;
    this._iconWord = '';
  }

  _buildCountGroups(meta) {
    // Usa los tiempos de palabra de las dos líneas de conteo para que los
    // números aparezcan justo con "uno, dos, tres".
    const lines = (meta.lines ?? []).filter((l) => l.kind === 'song' && /cuenta conmigo|salta conmigo/.test(l.text));
    const groups = [];
    for (const ln of lines) {
      const uno = ln.words?.[0];
      const dos = ln.words?.[1];
      const tres = ln.words?.[2];
      if (uno && dos && tres) {
        groups.push({ times: [uno.s, dos.s, tres.s + 0.06], end: Math.min(ln.end + 1.25, ln.start + 4.4) });
      }
    }
    if (!groups.length) {
      const b = this.events.countBells ?? [];
      if (b.length >= 6) groups.push({ times: [b[0], b[1], b[2]], end: b[2] + 2.2 }, { times: [b[3], b[4], b[5]], end: b[5] + 2.2 });
    }
    return groups;
  }

  /** Pre-dibuja lo invariante (título / tarjeta final) cuando las fuentes están listas. */
  async prepare() {
    if (this._textsReady) return;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    this._drawTitle(0);
    // El end card se dibuja dinámicamente cada frame en _updateEnd con animaciones
    this._textsReady = true;
  }

  /* ----------------------------- SUBTÍTULOS ----------------------------- */
  _drawSubtitle(t, line) {
    const { ctx, tex } = this.sub;
    ctx.clearRect(0, 0, 1280, 168);
    const cw = 1280;

    const sp = SPEAKER[line.who] ?? SPEAKER.both;
    const isSpeech = line.kind === 'speech';

    // Panel
    ctx.save();
    ctx.shadowColor = 'rgba(40, 14, 56, 0.35)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    rr(ctx, 26, 20, cw - 52, 128, 62);
    const grad = ctx.createLinearGradient(0, 20, 0, 148);
    if (isSpeech) {
      grad.addColorStop(0, 'rgba(64, 26, 84, 0.84)');
      grad.addColorStop(1, 'rgba(46, 18, 66, 0.88)');
    } else {
      grad.addColorStop(0, 'rgba(64, 26, 84, 0.80)');
      grad.addColorStop(1, 'rgba(92, 36, 112, 0.84)');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.stroke();

    // Chip de quién habla / canta
    ctx.font = '700 27px Fredoka, "Baloo 2", sans-serif';
    const chipText = sp.name;
    const tw = ctx.measureText(chipText).width;
    const chipW = tw + 44;
    const chipX = 74;
    const chipY = 2;
    rr(ctx, chipX, chipY, chipW, 40, 20);
    ctx.fillStyle = sp.color;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fffaf2';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(chipText, chipX + 22, chipY + 21);

    // Palabras con tamaño dinámico para que siempre quepan.
    const words = line.words ?? [];
    let font = 62;
    let space = 17;
    const fontOf = (f) => `700 ${f}px Fredoka, "Baloo 2", sans-serif`;
    const measure = (f) => {
      ctx.font = fontOf(f);
      const ws = words.map((w) => ctx.measureText(w.t).width);
      return { ws, total: ws.reduce((a, b) => a + b, 0) + space * Math.max(0, words.length - 1) };
    };
    let m = measure(font);
    while (m.total > 1120 && font > 40) {
      font -= 3;
      space = Math.max(9, Math.round(font * 0.27));
      m = measure(font);
    }

    let x = (cw - m.total) / 2;
    const baseY = 92;
    let activeIdx = -1;
    let activeCx = baseY; // cx de la palabra activa (para el icono sobre la letra)
    for (let i = 0; i < words.length; i++) {
      if (t >= words[i].s - 0.04) activeIdx = i;
    }
    if (activeIdx >= 0 && t > words[activeIdx].e + 0.35 && activeIdx < words.length - 1) activeIdx = -1;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const ww = m.ws[i];
      const cx = x + ww / 2;
      const isActive = i === activeIdx;
      const isPast = t >= w.e;
      let pop = 1;
      if (isActive) {
        const since = clamp((t - w.s) / 0.14, 0, 1);
        pop = 1 + 0.1 * (1 - easeOutCubic(since)) + 0.05;
        activeCx = cx;
      }
      ctx.save();
      ctx.translate(cx, baseY + (isActive ? -3 : 0));
      ctx.scale(pop, pop);
      ctx.font = fontOf(font);

      if (isActive) {
        ctx.lineWidth = Math.max(7, font * 0.14);
        ctx.strokeStyle = '#4a1f57';
        ctx.strokeText(w.t, -ww / 2, 0);
        ctx.fillStyle = '#ffe066';
        ctx.shadowColor = 'rgba(255, 224, 102, 0.75)';
        ctx.shadowBlur = 14;
        ctx.fillText(w.t, -ww / 2, 0);
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = isPast ? '#ffffff' : 'rgba(255, 246, 255, 0.72)';
        if (isSpeech && isPast) ctx.fillStyle = '#ffffff';
        ctx.fillText(w.t, -ww / 2, 0);
      }
      ctx.restore();
      x += ww + space;
    }

    // Icono animado sobre la palabra activa (salta de palabra en palabra)
    if (activeIdx >= 0 && activeCx !== baseY) {
      this._drawSubtitleIcon(ctx, activeCx, baseY - 22, t, activeIdx, this.meta.topicEmoji || '');
    }
    tex.needsUpdate = true;
  }

  /* ---------- Icono animado sobre la palabra activa del subtítulo ---------- */
  _drawSubtitleIcon(ctx, cx, cy, t, wordIdx, emoji) {
    // Reiniciar animación si cambió de palabra
    if (wordIdx !== this._iconWordIdx) {
      this._iconWordIdx = wordIdx;
      this._iconT = 0;
      this._iconWord = emoji;
    }
    this._iconT += 0.016; // ~60 fps paso

    const em = this._iconWord || '✨';
    const jump = Math.abs(Math.sin(this._iconT * 6)) * 14; // salto vertical
    const scale = 1 + Math.sin(this._iconT * 8) * 0.15; // respiración suave
    const rot = Math.sin(this._iconT * 4) * 0.15; // leve inclinación

    ctx.save();
    ctx.translate(cx, cy - jump);
    ctx.scale(scale, scale);
    ctx.rotate(rot);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 40px sans-serif';
    // Sombra del icono
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.fillText(em, 2, 2);
    // Icono principal
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#4a1f57';
    ctx.lineWidth = 3;
    ctx.strokeText(em, 0, 0);
    ctx.fillText(em, 0, 0);
    ctx.restore();
  }

  _updateSubtitles(t, st) {
    const line = st.line;
    const alpha = st.lineAlpha ?? 0;
    if (!line || alpha <= 0.01) {
      this.sub.mesh.visible = false;
      this._lastLine = null;
      return;
    }
    this.sub.mesh.visible = true;
    this.sub.mat.opacity = alpha;
    const lineChanged = this._lastLine !== line.id;
    const tChanged = Math.abs(t - this._lastSubT) > 0.012;
    if (lineChanged || tChanged) {
      this._drawSubtitle(t, line);
      this._lastLine = line.id;
      this._lastSubT = t;
    }
  }

  /* ------------------------------- TÍTULO ------------------------------- */
  _drawTitle(t) {
    const { ctx, tex } = this.title;
    const cw = 1420;
    const ch = 360;
    ctx.clearRect(0, 0, cw, ch);
    const pal = this.palette;

    // Píldora superior
    const pillText = String(this.meta.titleEyebrow || 'CANCIÓN INFANTIL ORIGINAL').toUpperCase();
    ctx.font = '700 30px Fredoka, sans-serif';
    const ptw = ctx.measureText(pillText).width;
    rr(ctx, cw / 2 - ptw / 2 - 30, 6, ptw + 60, 48, 24);
    ctx.fillStyle = 'rgba(255, 250, 242, 0.94)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = pal.accent;
    ctx.stroke();
    ctx.fillStyle = mixHex(pal.accent, '#000000', 0.25);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, cw / 2, 31);

    // Título principal con letras saltarinas (tamaño ajustado al texto)
    const text = String(this.meta.title || 'Lumi y Toto');
    const colors = pal.title;
    const chars = [...text];
    let fsize = 126;
    let widths = [];
    let total = 0;
    const maxW = 1330;
    while (fsize > 56) {
      ctx.font = `800 ${fsize}px "Baloo 2", Fredoka, sans-serif`;
      widths = chars.map((c) => ctx.measureText(c).width);
      total = widths.reduce((a, b) => a + b, 0);
      if (total <= maxW) break;
      fsize -= 5;
    }
    const font = `800 ${fsize}px "Baloo 2", Fredoka, sans-serif`;
    let x = (cw - total) / 2;
    const baseY = 128 + fsize * 0.46;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    let ci = 0;
    const bubSway = [];
    chars.forEach((c, i) => {
      const w = widths[i];
      const wob = Math.sin(t * 3.1 + i * 0.55) * 5;
      const tilt = Math.sin(t * 2.3 + i * 0.7) * 0.035;
      contextSave(ctx, x + w / 2, baseY + wob);
      ctx.rotate(tilt);
      if (c !== ' ') {
        const col = colors[ci % colors.length];
        ci++;
        ctx.font = font;
        // sombra
        ctx.fillStyle = 'rgba(74, 31, 87, 0.32)';
        ctx.strokeStyle = 'rgba(74, 31, 87, 0.32)';
        ctx.lineWidth = Math.max(14, fsize * 0.17);
        ctx.strokeText(c, -w / 2 + 5, 11);
        ctx.fillText(c, -w / 2 + 5, 11);
        // contorno blanco
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(12, fsize * 0.16);
        ctx.strokeText(c, -w / 2, 0);
        // relleno de color
        ctx.fillStyle = col;
        ctx.fillText(c, -w / 2, 0);
        // brillo
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillText(c, -w / 2 - 2, -3);
      } else {
        bubSway.push(c);
      }
      ctx.restore();
      x += w;
    });

    // Píldora inferior "con Lumi y Toto"
    const subText = String(this.meta.titleSub || 'con Lumi y Toto');
    let sfont = 46;
    ctx.font = `700 ${sfont}px Fredoka, sans-serif`;
    let stw = ctx.measureText(subText).width;
    while (stw > cw - 200 && sfont > 30) {
      sfont -= 3;
      ctx.font = `700 ${sfont}px Fredoka, sans-serif`;
      stw = ctx.measureText(subText).width;
    }
    const pillH = Math.round(sfont + 28);
    const sx = cw / 2 - stw / 2 - 46;
    const sy = 252 - Math.round((pillH - 74) / 2);
    rr(ctx, sx, sy, stw + 92, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(255, 250, 242, 0.94)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = colors[1] ?? pal.bubbles[1] ?? '#26b6ad';
    ctx.stroke();
    ctx.fillStyle = '#4a1f57';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(subText, cw / 2, sy + pillH / 2 + 1);

    // Burbujas decorativas
    const bc = [mixHex(pal.bubbles[0], '#ffffff', 0.55), mixHex(pal.bubbles[2] ?? '#8ecdf7', '#ffffff', 0.45), mixHex(pal.bubbles[1] ?? '#ffcc4d', '#ffffff', 0.35), mixHex(pal.bubbles[4] ?? '#b99cf6', '#ffffff', 0.4)];
    const bubs = [[140, 120, 34, bc[0]], [cw - 150, 168, 42, bc[1]], [cw - 230, 78, 20, bc[2]], [190, 236, 18, bc[3]]];
    for (const [bx, by, br, col] of bubs) {
      ctx.beginPath();
      ctx.arc(bx, by + Math.sin(t * 2 + bx) * 6, br, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx - br * 0.32, by - br * 0.34 + Math.sin(t * 2 + bx) * 6, br * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fill();
    }
    tex.needsUpdate = true;
  }

  _updateTitle(t) {
    const showStart = 0.25;
    const fullAt = 0.95;
    const outStart = 5.25;
    const outEnd = 6.05;
    if (t < showStart || t > outEnd) {
      this.title.mesh.visible = false;
      return;
    }
    this.title.mesh.visible = true;
    const inP = smooth(showStart, fullAt, t);
    const outP = smooth(outStart, outEnd, t);
    const scale = 0.72 + 0.28 * easeOutBack(clamp((t - showStart) / 0.75, 0, 1));
    this.title.mesh.scale.setScalar(scale * (1 + outP * 0.06));
    this.title.mesh.position.y = 2.72 + (1 - inP) * 0.4 + outP * 0.55;
    this.title.mat.opacity = inP * (1 - outP);
    this._drawTitle(t);
  }

  /* --------------------------- BURBUJAS DEL CONTEO --------------------------- */
  _updateCount(t) {
    let active = null;
    for (const g of this._countGroups) {
      if (t >= g.times[0] - 0.05 && t <= g.end) {
        active = g;
        break;
      }
    }
    if (!active) {
      this.count.mesh.visible = false;
      this._lastCountState = '';
      return;
    }
    const { ctx, tex } = this.count;
    ctx.clearRect(0, 0, 1024, 256);
    const pal = this.palette;
    const b0 = pal.bubbles[0] ?? '#ff6f91';
    const b1 = pal.bubbles[1] ?? '#ffb02e';
    const b2 = pal.bubbles[2] ?? '#26b6ad';
    const colors = [[b0, mixHex(b0, '#ffffff', 0.72)], [b1, mixHex(b1, '#ffffff', 0.7)], [b2, mixHex(b2, '#ffffff', 0.7)]];
    const cols = [336, 512, 688];
    const outP = smooth(active.end - 0.3, active.end, t);
    let any = false;
    for (let i = 0; i < 3; i++) {
      const dt = t - active.times[i];
      if (dt < 0) continue;
      any = true;
      const pop = easeOutBack(clamp(dt / 0.34, 0, 1), 2.4);
      const fade = 1 - outP;
      const bob = Math.sin(t * 2.6 + i * 1.3) * 6;
      const cx = cols[i];
      const cy = 128 + bob - (1 - clamp(dt / 0.34, 0, 1)) * 26;
      const r = 88 * pop * (0.92 + 0.05 * Math.sin(t * 4 + i));
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill();
      const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, colors[i][1]);
      g.addColorStop(0.85, colors[i][0]);
      g.addColorStop(1, colors[i][0]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy - r * 0.34, r * 0.26, Math.PI * 1.02, Math.PI * 1.62);
      ctx.lineWidth = r * 0.12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();
      ctx.font = `800 ${Math.round(r * 1.25)}px "Baloo 2", Fredoka, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = r * 0.14;
      ctx.strokeStyle = '#4a1f57';
      ctx.strokeText(String(i + 1), cx, cy + r * 0.06);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(i + 1), cx, cy + r * 0.06);
      ctx.restore();
    }
    this.count.mesh.visible = any;
    if (any) tex.needsUpdate = true;
  }

  /* ------------------------------ ¡CLAC! ------------------------------ */
  _updateClap(t) {
    let idx = -1;
    let dt = 0;
    for (let i = 0; i < this._clapTimes.length; i++) {
      const d = t - this._clapTimes[i];
      if (d >= -0.02 && d <= 0.42) {
        idx = i;
        dt = Math.max(0, d);
        break;
      }
    }
    if (idx < 0) {
      this.clap.mesh.visible = false;
      this._lastClapIdx = -1;
      return;
    }
    this.clap.mesh.visible = true;
    const p = clamp(dt / 0.42, 0, 1);
    const pop = easeOutBack(clamp(dt / 0.16, 0, 1), 2.6);
    this.clap.mesh.scale.setScalar(0.65 + 0.4 * pop);
    this.clap.mesh.rotation.z = (idx % 2 ? -1 : 1) * 0.13;
    this.clap.mat.opacity = 1 - smooth(0.28, 0.42, dt);

    const { ctx, tex } = this.clap;
    ctx.clearRect(0, 0, 540, 270);
    const cx = 270;
    const cy = 140;
    // estallido
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(dt * 1.4);
    ctx.fillStyle = '#fff3b0';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const spikes = 14;
    const rot = (idx % 2) * 0.2;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? (i % 4 === 0 ? 128 : 104) : 62;
      const a = (i / (spikes * 2)) * Math.PI * 2 + rot;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // texto
    ctx.save();
    ctx.translate(cx, cy + 4);
    ctx.rotate(-0.07 + (idx % 2 ? 0.14 : 0));
    ctx.font = '800 108px "Baloo 2", Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 22;
    ctx.strokeStyle = this.palette.accent;
    ctx.strokeText('¡CLAC!', 0, 0);
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#4a1f57';
    ctx.strokeText('¡CLAC!', 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('¡CLAC!', 0, 0);
    ctx.restore();
    // manitas
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + s * (88 + p * 22), cy - 78 - p * 10);
      ctx.rotate(s * (0.5 - p * 0.25));
      rr(ctx, -20, -26, 40, 52, 18);
      ctx.fillStyle = '#ffcfae';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#4a1f57';
      ctx.stroke();
      ctx.restore();
    }
    tex.needsUpdate = true;
    this._lastClapIdx = idx;
  }

  /* --------------------- HIELO + CORTINILLA DE TRANSICIÓN --------------------- */
  _updateFx(t, st) {
    const freeze = st.freeze ?? 0;
    const iceBurst = st.iceBurst ?? 0;
    const strength = Math.max(freeze, iceBurst);
    if (strength <= 0.01) {
      this.fx.mesh.visible = false;
    } else {
      this.fx.mesh.visible = true;
      const { ctx, tex } = this.fx;
      ctx.clearRect(0, 0, W, H);
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.82);
      g.addColorStop(0, 'rgba(200, 240, 255, 0)');
      g.addColorStop(0.7, `rgba(170, 226, 255, ${0.22 * strength})`);
      g.addColorStop(1, `rgba(122, 198, 255, ${0.62 * strength})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(255,255,255,${0.85 * strength})`;
      ctx.lineCap = 'round';
      const flakes = [[70, 90, 30], [W - 80, 110, 36], [90, H - 210, 24], [W - 90, H - 230, 30], [W / 2 - 260, 62, 18], [W / 2 + 250, 70, 20]];
      flakes.forEach(([fx, fy, r], i) => {
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(t * 0.3 * (i % 2 ? 1 : -1) + i);
        for (let k = 0; k < 6; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -r);
          ctx.stroke();
          ctx.lineWidth = 4;
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(0, -r * 0.55);
            ctx.lineTo(s * r * 0.28, -r * 0.8);
            ctx.stroke();
          }
        }
        ctx.restore();
      });
      tex.needsUpdate = true;
    }

    const wipe = st.wipe;
    if (!wipe || wipe.p <= 0.001 || wipe.p >= 0.999) {
      this.wipe.mesh.visible = false;
    } else {
      this.wipe.mesh.visible = true;
      const { ctx, tex } = this.wipe;
      const p = wipe.p;
      const a = Math.sin(Math.PI * p);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = `rgba(255, 246, 236, ${0.88 * a})`;
      ctx.fillRect(0, 0, W, H);
      const pal = this.palette;
      const cols = pal.bubbles.map((c) => mixHex(c, '#ffffff', 0.28));
      cols.push(pal.accent, '#ffffff');
      const rnd = (n) => {
        const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
        return x - Math.floor(x);
      };
      for (let i = 0; i < 26; i++) {
        const bx = rnd(i + 1) * W;
        const by = rnd(i + 31) * H;
        const delay = rnd(i + 71) * 0.35;
        const local = clamp((p - delay) / 0.55, 0, 1);
        const rad = (30 + rnd(i + 11) * 90) * easeOutCubic(local) * 2.1;
        if (rad < 1) continue;
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fillStyle = cols[i % cols.length];
        ctx.globalAlpha = 0.72 * a;
        ctx.fill();
        ctx.globalAlpha = 0.95 * a;
        ctx.lineWidth = 8;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx - rad * 0.32, by - rad * 0.34, rad * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      tex.needsUpdate = true;
    }
  }

  /* ------------------------------ TARJETA FINAL ------------------------------ */
  _drawEndCard(t) {
    const { ctx, tex } = this.end;
    const pal = this.palette;
    ctx.clearRect(0, 0, W, H);
    const veil = ctx.createRadialGradient(W / 2, H * 0.46, 120, W / 2, H / 2, W * 0.62);
    veil.addColorStop(0, 'rgba(255, 249, 242, 0.72)');
    veil.addColorStop(0.65, 'rgba(255, 242, 236, 0.62)');
    veil.addColorStop(1, 'rgba(255, 228, 236, 0.55)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);

    const cw = 920;
    const chh = 380;
    const cx = (W - cw) / 2;
    const cy = 96;
    ctx.save();
    ctx.shadowColor = 'rgba(74, 31, 87, 0.28)';
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 14;
    rr(ctx, cx, cy, cw, chh, 70);
    ctx.fillStyle = 'rgba(255, 252, 247, 0.96)';
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 10;
    ctx.strokeStyle = mixHex(pal.accent, '#ffffff', 0.25);
    ctx.stroke();
    rr(ctx, cx + 22, cy + 22, cw - 44, chh - 44, 52);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(38, 182, 173, 0.5)';
    ctx.stroke();

    // título con letras saltarinas (animado con t)
    const text = String(this.meta.title || 'Lumi y Toto');
    const colors = pal.title;
    const chars = [...text];
    let fsize = 92;
    let ws = [];
    let tot = 0;
    while (fsize > 46) {
      ctx.font = `800 ${fsize}px "Baloo 2", Fredoka, sans-serif`;
      ws = chars.map((c) => ctx.measureText(c).width);
      tot = ws.reduce((a, b) => a + b, 0);
      if (tot <= cw - 110) break;
      fsize -= 4;
    }
    ctx.font = `800 ${fsize}px "Baloo 2", Fredoka, sans-serif`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    let x = (W - tot) / 2;
    const ty = 232 - Math.round((92 - fsize) * 0.3);
    let ci = 0;
    chars.forEach((c, i) => {
      if (c !== ' ') {
        const wob = Math.sin(t * 4 + i * 0.6) * 4;
        const tilt = Math.sin(t * 2.5 + i * 0.8) * 0.03;
        ctx.save();
        ctx.translate(x + ws[i] / 2, ty + wob);
        ctx.rotate(tilt);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(8, fsize * 0.15);
        ctx.strokeText(c, -ws[i] / 2, 0);
        ctx.fillStyle = colors[ci % colors.length];
        ci++;
        ctx.fillText(c, -ws[i] / 2, 0);
        ctx.restore();
      } else {
        // burbuja decorativa en espacios
        ctx.save();
        ctx.translate(x + ws[i] / 2 + 5, ty - 10 + Math.sin(t * 3 + i) * 6);
        ctx.fillStyle = pal.bubbles[i % pal.bubbles.length] ?? '#ff6f91';
        ctx.beginPath();
        ctx.arc(0, 0, 12 + Math.sin(t * 4 + i) * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      x += ws[i];
    });

    // gracias + sub
    const thanks = String(this.meta.endCard?.thanks || '¡Gracias por cantar con Lumi y Toto!');
    let thFont = 46;
    ctx.textAlign = 'center';
    while (thFont > 28) {
      ctx.font = `700 ${thFont}px Fredoka, sans-serif`;
      if (ctx.measureText(thanks).width <= cw - 90) break;
      thFont -= 2;
    }
    const thanksPop = 1 + Math.sin(t * 6) * 0.05;
    ctx.save();
    ctx.translate(W / 2, 316);
    ctx.scale(thanksPop, thanksPop);
    ctx.fillStyle = '#4a1f57';
    ctx.fillText(thanks, 0, 0);
    ctx.restore();
    ctx.font = '700 30px Fredoka, sans-serif';
    ctx.fillStyle = '#7a4b8a';
    const sub = String(this.meta.endCard?.sub || 'y besos al viento');
    ctx.fillText(sub, W / 2, 370);

    // ── MENSAJE "LIKE Y SUSCRÍBETE" CON ANIMACIONES PARA NIÑOS ──
    const likeSub = String(this.meta.endCard?.likeSubscribe || '¡No olvides darle like y suscribirte para más aventuras de Lumi y Toto!');
    const lsFont = 34;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `700 ${lsFont}px Fredoka, sans-serif`;
    const lsW = ctx.measureText(likeSub).width;
    const lsX = W / 2;
    const lsY = 430;
    // Fondo brillante animado detrás del mensaje
    const lsPop = 1 + Math.sin(t * 8) * 0.1;
    const lsGlow = 0.4 + 0.3 * Math.abs(Math.sin(t * 4));
    const grad = ctx.createRadialGradient(lsX, lsY, 10, lsX, lsY, lsW / 2 + 40);
    grad.addColorStop(0, `rgba(255, 255, 255, ${0.9 * lsGlow})`);
    grad.addColorStop(1, `rgba(255, 255, 255, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lsX, lsY, lsW / 2 + 50, 0, Math.PI * 2);
    ctx.fill();
    // Texto del mensaje
    ctx.fillStyle = '#4a1f57';
    ctx.shadowColor = 'rgba(255, 111, 145, 0.6)';
    ctx.shadowBlur = 12;
    ctx.fillText(likeSub, lsX, lsY);
    ctx.shadowBlur = 0;
    ctx.restore();

    // Animaciones: pulgar arriba (👍) y campana (🔔) que saltan alternados
    const thumbsT = Math.sin(t * 5) * 14; // salto vertical del pulgar
    const bellT = Math.cos(t * 5 + 1) * 14; // salto vertical de la campana (fase opuesta)
    const thumbsScale = 1 + Math.sin(t * 10) * 0.12;
    const bellScale = 1 + Math.cos(t * 10) * 0.12;

    // 👍 Pulgar arriba a la izquierda del mensaje
    ctx.save();
    ctx.translate(lsX - 150, lsY - 50 + thumbsT);
    ctx.scale(thumbsScale, thumbsScale);
    ctx.rotate(Math.sin(t * 3) * 0.1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 72px sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.fillText('👍', 3, 3);
    ctx.fillStyle = '#4a1f57';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeText('👍', 0, 0);
    ctx.fillText('👍', 0, 0);
    ctx.restore();

    // 🔔 Campana a la derecha del mensaje
    ctx.save();
    ctx.translate(lsX + 150, lsY - 50 + bellT);
    ctx.scale(bellScale, bellScale);
    ctx.rotate(Math.cos(t * 3) * 0.1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 72px sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.fillText('🔔', 3, 3);
    ctx.fillStyle = '#ffd700';
    ctx.strokeStyle = '#4a1f57';
    ctx.lineWidth = 5;
    ctx.strokeText('🔔', 0, 0);
    ctx.fillText('🔔', 0, 0);
    // Anillo de sonido alrededor de la campana
    const ringR = 30 + Math.sin(t * 12) * 8;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 215, 0, ${0.5 * (1 - Math.abs(Math.sin(t * 12)))})`;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    // Botón "SUSCRÍBETE" animado debajo del mensaje
    const subBtnPulse = 1 + Math.sin(t * 7) * 0.15;
    const subBtnX = W / 2;
    const subBtnY = lsY + 45;
    const subBtnW = 320;
    const subBtnH = 60;
    ctx.save();
    ctx.translate(subBtnX, subBtnY);
    ctx.scale(subBtnPulse, subBtnPulse);
    rr(ctx, -subBtnW / 2, -subBtnH / 2, subBtnW, subBtnH, 30);
    const btnGrad = ctx.createLinearGradient(-subBtnW / 2, -subBtnH / 2, subBtnW / 2, subBtnH / 2);
    btnGrad.addColorStop(0, '#ff6f91');
    btnGrad.addColorStop(1, '#ff5fa2');
    ctx.fillStyle = btnGrad;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 34px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SUSCRÍBETE 👇', 0, 0);
    // Flecha abajo parpadeante
    const arrowAlpha = 0.5 + 0.5 * Math.abs(Math.sin(t * 10));
    ctx.globalAlpha = arrowAlpha;
    ctx.font = '700 40px sans-serif';
    ctx.fillText('▼', 0, 22);
    ctx.globalAlpha = 1;
    ctx.restore();

    // burbujas decorativas (detrás de las insignias para no tapar el texto)
    const decoCols = [0, 2, 1, 4, 2, 5].map((i) => mixHex(pal.bubbles[i % pal.bubbles.length] ?? '#ff6f91', '#ffffff', 0.62));
    const deco = [
      [cx + 36, cy + 26 + Math.sin(t * 2) * 4, 34, decoCols[0]],
      [cx + cw - 40, cy + 50 + Math.cos(t * 2.5) * 4, 42, decoCols[1]],
      [cx + cw - 92, cy + chh - 38 + Math.sin(t * 1.8) * 4, 28, decoCols[2]],
      [cx + 70, cy + chh - 46 + Math.cos(t * 2.2) * 4, 24, decoCols[3]],
      [cx - 42, cy + chh - 70 + Math.sin(t * 2.7) * 4, 22, decoCols[4]],
      [cx + cw + 36, cy + chh - 96 + Math.cos(t * 1.9) * 4, 26, decoCols[5]],
    ];
    for (const [dx, dy, dr, col] of deco) {
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(dx - dr * 0.3, dy - dr * 0.32, dr * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // insignias (animadas con leve pulsación)
    const badges = ['Canción original', 'Voz y música con IA', 'Hecho con Three.js'];
    ctx.font = '700 24px Nunito, Fredoka, sans-serif';
    const bw = badges.map((b) => ctx.measureText(b).width + 44);
    const gap = 16;
    const totalB = bw.reduce((a, b) => a + b, 0) + gap * (badges.length - 1);
    let bx = (W - totalB) / 2;
    const by = 408 + Math.sin(t * 3) * 2;
    badges.forEach((b, i) => {
      const badgePop = 1 + Math.sin(t * 5 + i * 2) * 0.03;
      ctx.save();
      ctx.translate(bx + bw[i] / 2, by + 24);
      ctx.scale(badgePop, badgePop);
      rr(ctx, -bw[i] / 2, -23, bw[i], 46, 23);
      ctx.fillStyle = [mixHex(pal.bubbles[0] ?? '#ff6f91', '#ffffff', 0.78), mixHex(pal.bubbles[2] ?? '#26b6ad', '#ffffff', 0.8), mixHex(pal.bubbles[4] ?? '#b99cf6', '#ffffff', 0.78)][i % 3];
      ctx.fill();
      ctx.fillStyle = '#4a1f57';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b, 0, 0);
      ctx.restore();
      bx += bw[i] + gap;
    });
    tex.needsUpdate = true;
  }

  _updateEnd(t, duration, st) {
    const start = st.endCardStart ?? duration - 4.15;
    const p = smooth(start, start + 0.9, t);
    if (p <= 0.005) {
      this.end.mesh.visible = false;
    } else {
      this.end.mesh.visible = true;
      this.end.mat.opacity = p;
      const s = 0.94 + 0.06 * easeOutBack(clamp((t - start) / 1.0, 0, 1), 1.2);
      this.end.mesh.scale.setScalar(s);
    }
    // Redibujar el end card cada frame para las animaciones de like/suscribirse
    if (this.end.mesh.visible && p > 0.01) {
      this._drawEndCard(t);
    }
    const fp = smooth(duration - 0.75, duration - 0.08, t);
    this.fade.mesh.visible = fp > 0.005;
    this.fade.mat.opacity = fp * 0.96;
  }

  /* ------------------------------ UPDATE PRINCIPAL ------------------------------ */
  update(t, st) {
    this._updateFx(t, st);
    this._updateSubtitles(t, st);
    this._updateTitle(t);
    this._updateCount(t);
    this._updateClap(t);
    this._updateEnd(t, this.meta.duration, st);
  }
}

function contextSave(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
}
