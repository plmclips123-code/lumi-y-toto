import * as THREE from 'three';

/** Palette shared by the whole original universe (Lumi y Toto). */
export const PALETTE = {
  plum: 0x4a1f57,
  plumDark: 0x33143f,
  hair: 0x5b2b6b,
  hairLight: 0x7c3f92,
  skin: 0xffcfae,
  skinLight: 0xffe1c9,
  blush: 0xff8fa6,
  coral: 0xff6f91,
  coralDeep: 0xf24f7c,
  coralLight: 0xffa6bb,
  peach: 0xffb38a,
  sun: 0xffcc4d,
  sunDeep: 0xffb02e,
  cream: 0xfff4e2,
  white: 0xffffff,
  mint: 0x6fe0cf,
  mintDeep: 0x37c2b5,
  mintLight: 0xb9f5ec,
  teal: 0x26b6ad,
  tealDeep: 0x158a88,
  sky: 0x8ecdf7,
  skyDeep: 0x61b5ef,
  lavender: 0xc3a8f8,
  lilac: 0xe0d2ff,
  grass: 0x9fe6b8,
  grassDeep: 0x67c998,
  leaf: 0x63cf9d,
  leafDeep: 0x3eaf82,
  wood: 0xf0b98f,
  woodDeep: 0xd38f65,
  yellow: 0xffe066,
  brown: 0x8c4a2f,
  brownLight: 0xb96f45,
  mouth: 0x4a1a33,
  tongue: 0xff7d96,
};

const matCache = new Map();

function cacheKey(prefix, color, opts) {
  return `${prefix}:${color}:${JSON.stringify(opts ?? {})}`;
}

/**
 * Soft clay / vinyl toy material: matte enough to feel warm, with a gentle sheen.
 */
export function clay(color, opts = {}) {
  const key = cacheKey('clay', color, opts);
  if (!opts.unique && matCache.has(key)) return matCache.get(key);
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: opts.roughness ?? 0.52,
    metalness: 0,
    clearcoat: opts.clearcoat ?? 0.32,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.55,
    sheen: opts.sheen ?? 0.35,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(opts.sheenColor ?? 0xffffff),
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    depthWrite: opts.depthWrite ?? true,
  });
  if (!opts.unique) matCache.set(key, mat);
  return mat;
}

/** Glossy vinyl for eyes, shoes, candy details. */
export function glossy(color, opts = {}) {
  const key = cacheKey('glossy', color, opts);
  if (!opts.unique && matCache.has(key)) return matCache.get(key);
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: opts.roughness ?? 0.12,
    metalness: 0,
    clearcoat: opts.clearcoat ?? 1,
    clearcoatRoughness: 0.06,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    depthWrite: opts.depthWrite ?? true,
  });
  if (!opts.unique) matCache.set(key, mat);
  return mat;
}

/** Light emitting material for bulbs, stars and suns. */
export function glow(color, intensity = 1.4, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: opts.roughness ?? 0.35,
    metalness: 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

/** Soap bubble film: transparent, iridescent, double sided. */
export function bubbleFilm(color = 0xffffff, opacity = 0.26) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    iridescence: 1,
    iridescenceIOR: 1.32,
    iridescenceThicknessRange: [120, 520],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
}

/** Vertical gradient canvas texture for sky backdrops. */
export function gradientTexture(stops, width = 16, height = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, height);
  stops.forEach(([offset, color]) => g.addColorStop(offset, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/** Radial glow texture (used for lens-like halos and twinkles). */
export function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.55)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft blob shadow texture for fake contact shadows (cheap and deterministic). */
export function blobShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
  g.addColorStop(0, 'rgba(58, 28, 74, 0.55)');
  g.addColorStop(0.55, 'rgba(58, 28, 74, 0.24)');
  g.addColorStop(1, 'rgba(58, 28, 74, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function clearMaterialCache() {
  matCache.clear();
}
