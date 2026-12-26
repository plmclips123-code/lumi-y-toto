import * as THREE from 'three';

/**
 * Expressive 2D mouth drawn on a canvas and mapped onto a small plane
 * that sits on the character's face. Fully deterministic: draw(state) is
 * called from the timeline with lip-sync values, so offline rendering and
 * live playback produce identical frames.
 *
 * NUEVO: sistema de visemes por fonema para que la boca se abra de forma
 * natural según la letra que se canta (A, E, I, O, U, M/B/P, T/D/N, S, R, L...)
 * y la magnitud de apertura depende del tono/intensidad del momento.
 */

const clamp = THREE.MathUtils.clamp;

/**
 * Clasifica un fonema aproximado en un viseme. Devuelve el id del viseme.
 * Se usa la primera vocal/sonido relevante de la palabra activa.
 */
export function visemeFor(text = '') {
  const s = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-zñáéíóúü\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return 'closed';

  // Vocales con tilde → vocal base
  const norm = s
    .replace(/á/g, 'a').replace(/é/g, 'e').replace(/í/g, 'i')
    .replace(/ó/g, 'o').replace(/ú/g, 'u').replace(/ü/g, 'u')
    .replace(/ñ/g, 'n');

  const first = norm.charAt(0);
  const word = norm.replace(/\s+/g, '');

  // Detectar consonantes iniciales fuertes que cierran la boca
  if (/^(m|b|p)/.test(word)) return 'closed';
  if (/^(t|d|n|l)/.test(word)) return 'small';
  if (/^(s|z|c)/.test(word)) return 'wide';
  if (/^(r)/.test(word)) return 'tongue';
  if (/^(ch|j|g)/.test(word)) return 'round';
  if (/^(v|f)/.test(word)) return 'teeth';

  // Vocales
  if (first === 'a') return 'a';
  if (first === 'e') return 'e';
  if (first === 'i') return 'i';
  if (first === 'o') return 'o';
  if (first === 'u') return 'u';

  // Otras letras
  if (/^[h]/ .test(word)) return 'open';
  if (/^[y]/ .test(word)) return 'i';
  return 'open';
}

/**
 * Parámetros de dibujo por viseme. Cada uno define la forma base de la boca.
 */
export const VISEME_SHAPES = {
  closed:   { open: 0.0, smile: 0.95, width: 1.0, pucker: 0.0 },   // labios cerrados (m, b, p, silencio)
  small:    { open: 0.18, smile: 0.90, width: 0.95, pucker: 0.0 }, // t, d, n, l (abierta pequeña)
  wide:     { open: 0.25, smile: 0.85, width: 1.15, pucker: 0.0 }, // s, z, c (abierta lateral, dientes)
  tongue:   { open: 0.20, smile: 0.88, width: 1.0, pucker: 0.0 },  // r (lengua arriba)
  round:    { open: 0.35, smile: 0.70, width: 0.85, pucker: 0.4 }, // ch, j, g (labiovelar)
  teeth:    { open: 0.30, smile: 0.80, width: 1.10, pucker: 0.1 }, // v, f (dientes visibles)
  open:     { open: 0.45, smile: 0.82, width: 1.05, pucker: 0.0 }, // h (abierta media)
  a:        { open: 0.75, smile: 0.60, width: 1.10, pucker: 0.0 }, // A (abierta grande)
  e:        { open: 0.55, smile: 0.90, width: 1.15, pucker: 0.0 }, // E (abierta lateral)
  i:        { open: 0.20, smile: 0.95, width: 1.25, pucker: 0.0 }, // I (casi cerrada, sonrisa)
  o:        { open: 0.65, smile: 0.55, width: 0.80, pucker: 0.55 }, // O (redonda)
  u:        { open: 0.30, smile: 0.50, width: 0.70, pucker: 0.85 }, // U (muy redonda, labios adelante)
};

export function createMouth({ width = 0.46, height = 0.23, canvasW = 256, canvasH = 128, lineColor = '#4a1a33' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.renderOrder = 6;

  const cx = canvasW / 2;
  const cy = canvasH / 2;
  const K = canvasW / 256;
  let lastKey = '';

  /**
   * Dibuja la boca. `state` puede incluir:
   *   open (0-1): magnitud de apertura (de 0 = cerrada a 1 = muy abierta)
   *   smile (-1 a 1): curvatura de los labios
   *   width (0.45-1.35): ancho de la boca
   *   pucker (0-1): labios hacia adelante (beso / u / o)
   *   viseme: string opcional ('a','e','i','o','u','closed',...) que fija la forma base
   *   tone (0-1): intensidad/tono del momento (afecta cuánto se abre la boca realmente)
   */
  function draw(state = {}) {
    const baseOpen = THREE.MathUtils.clamp(state.open ?? 0, 0, 1);
    const tone = THREE.MathUtils.clamp(state.tone ?? 1, 0, 1); // 1 = intensidad máxima
    const smile = THREE.MathUtils.clamp(state.smile ?? 0.85, -1, 1);
    const wide = THREE.MathUtils.clamp(state.width ?? 1, 0.45, 1.35);
    const pucker = THREE.MathUtils.clamp(state.pucker ?? 0, 0, 1);

    // Si se pide un viseme concreto, usamos su forma base; si no, open/smile/pucker directos.
    let vOpen = baseOpen;
    let vSmile = smile;
    let vWide = wide;
    let vPucker = pucker;

    if (state.viseme && VISEME_SHAPES[state.viseme]) {
      const vs = VISEME_SHAPES[state.viseme];
      vOpen = vs.open;
      vSmile = vs.smile;
      vWide = vs.width;
      vPucker = vs.pucker;
    }

    // Magnitud de apertura real: el viseme da la forma, el tono escala cuánto se abre.
    // open=0 → boca cerrada aunque el viseme sea 'a' (pausa entre palabras).
    const openReal = Math.pow(vOpen, 0.85) * tone;
    const smileReal = vSmile;
    const wideReal = vWide;
    const puckerReal = vPucker;

    const key = `${openReal.toFixed(3)}:${smileReal.toFixed(2)}:${wideReal.toFixed(2)}:${puckerReal.toFixed(2)}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();
    ctx.scale(K, K);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Boca cerrada (m, b, p, silencio) → línea sonriente gruesa
    if (openReal < 0.05) {
      const hw = 74 * wideReal;
      const cornerY = cy - 12 * smileReal;
      ctx.beginPath();
      ctx.moveTo(cx - hw, cornerY);
      ctx.quadraticCurveTo(cx, cornerY + 56 * smileReal + 6, cx + hw, cornerY);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(cx - hw, cornerY, 7, 0, Math.PI * 2);
      ctx.arc(cx + hw, cornerY, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      texture.needsUpdate = true;
      return;
    }

    // "Oh" / besos / u muy cerrado → boquita redonda hacia adelante
    if (puckerReal > 0.45) {
      const r = (22 + 13 * openReal) * wideReal;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2, r * 0.92, r, 0, 0, Math.PI * 2);
      ctx.fillStyle = lineColor;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3, r * 0.58, r * 0.66, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#7b2c4f';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy + r * 0.42, r * 0.36, r * 0.28, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ff8ea4';
      ctx.fill();
      ctx.restore();
      texture.needsUpdate = true;
      return;
    }

    // Boca abierta cantando. hw se estrecha cuando está muy abierta (o/u).
    const hw = (84 * wideReal) * (1 - 0.22 * openReal);
    const hh = 10 + 76 * Math.pow(openReal, 0.82);
    const mcy = cy + 4 + 2 * openReal;
    const cornerLift = 9 * smileReal;

    // Contorno de labios
    ctx.beginPath();
    ctx.moveTo(cx - hw, mcy - cornerLift);
    ctx.bezierCurveTo(cx - hw * 0.72, mcy - hh * 1.12, cx + hw * 0.72, mcy - hh * 1.12, cx + hw, mcy - cornerLift);
    ctx.bezierCurveTo(cx + hw * 1.02, mcy + hh * 0.95, cx + hw * 0.55, mcy + hh * 1.22, cx, mcy + hh * 1.18);
    ctx.bezierCurveTo(cx - hw * 0.55, mcy + hh * 1.22, cx - hw * 1.02, mcy + hh * 0.95, cx - hw, mcy - cornerLift);
    ctx.closePath();
    ctx.fillStyle = lineColor;
    ctx.fill();

    ctx.save();
    ctx.clip();
    // Lengua
    ctx.beginPath();
    ctx.ellipse(cx + 2, mcy + hh * 0.86, hw * 0.62, hh * 0.52, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ff7d96';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - 8, mcy + hh * 0.76, hw * 0.26, hh * 0.16, -0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffa6b8';
    ctx.fill();
    // Dientes superiores para aperturas medias
    if (openReal < 0.8) {
      const th = hh * 0.3;
      ctx.beginPath();
      ctx.ellipse(cx, mcy - hh * 0.98, hw * 0.74, th, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fffaf3';
      ctx.fill();
    }
    ctx.restore();

    // Contorno
    ctx.lineWidth = 7;
    ctx.strokeStyle = lineColor;
    ctx.stroke();
    ctx.restore();
    texture.needsUpdate = true;
  }

  draw({ open: 0, smile: 0.85, width: 1, pucker: 0 });

  return { mesh, draw, texture, canvas, visemeFor };
}
