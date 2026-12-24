import * as THREE from 'three';

/**
 * Expressive 2D mouth drawn on a canvas and mapped onto a small plane
 * that sits on the character's face. Fully deterministic: draw(state) is
 * called from the timeline with lip-sync values, so offline rendering and
 * live playback produce identical frames.
 */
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

  function draw(state = {}) {
    const open = THREE.MathUtils.clamp(state.open ?? 0, 0, 1);
    const smile = THREE.MathUtils.clamp(state.smile ?? 0.75, -1, 1);
    const wide = THREE.MathUtils.clamp(state.width ?? 1, 0.45, 1.35);
    const pucker = THREE.MathUtils.clamp(state.pucker ?? 0, 0, 1);
    const key = `${open.toFixed(3)}:${smile.toFixed(2)}:${wide.toFixed(2)}:${pucker.toFixed(2)}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();
    ctx.scale(K, K);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (pucker > 0.45) {
      // "Oh" / blowing bubbles: small round mouth.
      const r = (22 + 13 * open) * wide;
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

    if (open < 0.055) {
      // Closed, happy smile: thick rounded curve with dimples.
      const hw = 74 * wide;
      const cornerY = cy - 12 * smile;
      ctx.beginPath();
      ctx.moveTo(cx - hw, cornerY);
      ctx.quadraticCurveTo(cx, cornerY + 56 * smile + 6, cx + hw, cornerY);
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

    // Open singing mouth. Wider when barely open (aaah), rounder when very open (oh).
    const hw = (84 * wide) * (1 - 0.22 * open);
    const hh = 10 + 76 * Math.pow(open, 0.82);
    const mcy = cy + 4 + 2 * open;
    const cornerLift = 9 * smile;

    // Top lip corners lift into a smile shape: build a rounded mouth path.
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
    // tongue
    ctx.beginPath();
    ctx.ellipse(cx + 2, mcy + hh * 0.86, hw * 0.62, hh * 0.52, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ff7d96';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - 8, mcy + hh * 0.76, hw * 0.26, hh * 0.16, -0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffa6b8';
    ctx.fill();
    // upper teeth band for medium openings
    if (open < 0.8) {
      const th = hh * 0.3;
      ctx.beginPath();
      ctx.ellipse(cx, mcy - hh * 0.98, hw * 0.74, th, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fffaf3';
      ctx.fill();
    }
    ctx.restore();

    // outline
    ctx.lineWidth = 7;
    ctx.strokeStyle = lineColor;
    ctx.stroke();
    ctx.restore();
    texture.needsUpdate = true;
  }

  draw({ open: 0, smile: 0.85, width: 1, pucker: 0 });

  return { mesh, draw, texture, canvas };
}
