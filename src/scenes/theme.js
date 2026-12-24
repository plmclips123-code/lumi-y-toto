import { ENV_ATMOSPHERE } from './environments.js';

/** '#rrggbb' (o número) → entero 0xrrggbb. */
export function hexColor(value, fallback = 0xffffff) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const s = String(value ?? '').trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(s)) return parseInt(s, 16);
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return parseInt(s.split('').map((c) => c + c).join(''), 16);
  }
  return fallback;
}

/** '#rrggbb' + alpha → 'rgba(r,g,b,a)' para canvas 2D. */
export function rgba(value, alpha = 1) {
  const n = hexColor(value, 0xffffff);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Mezcla dos colores hex (0..1) → '#rrggbb'. */
export function mixHex(a, b, k = 0.5) {
  const x = hexColor(a), y = hexColor(b);
  const ch = (n, sh) => (n >> sh) & 255;
  const m = (sh) => Math.round(ch(x, sh) + (ch(y, sh) - ch(x, sh)) * k);
  return `#${[16, 8, 0].map((sh) => m(sh).toString(16).padStart(2, '0')).join('')}`;
}

/** Aclara (k>0) u oscurece (k<0) un color hex. */
export function shade(value, k = 0) {
  return mixHex(value, k >= 0 ? '#ffffff' : '#000000', Math.abs(k));
}

export function luminance(value) {
  const n = hexColor(value);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Elige el color de texto (oscuro/claro) con mejor contraste sobre `bg`. */
export function contrastInk(bg, dark = '#3b1c4d', light = '#ffffff') {
  return luminance(bg) > 0.58 ? dark : light;
}

/** Paleta de respaldo si el metadato no trae tema (nunca debería ocurrir). */
export const DEFAULT_THEME = {
  mood: 'pradera',
  bg: ['#7ec8f8', '#c9ecff', '#fff0d4', '#ffe4d0'],
  fog: '#d6efff',
  bubbles: ['#ff6b8a', '#ffc93c', '#3fa9f5', '#38c98f', '#b07cff', '#ff8f4d'],
  accent: '#ff6f91',
  ink: '#4a1f57',
  hemi: ['#e4f6ff', '#ffe1c8', 1.18],
  dir: ['#fff1d8', 2.6],
  exposure: 1.02,
  decor: 'bubbles',
};

export function normalizeTheme(theme) {
  const t = theme ?? {};
  const arr = (v, fb) => (Array.isArray(v) && v.length >= 4 ? v : fb);
  return {
    mood: t.mood ?? DEFAULT_THEME.mood,
    bg: arr(t.bg, DEFAULT_THEME.bg),
    fog: t.fog ?? DEFAULT_THEME.fog,
    bubbles: arr(t.bubbles, DEFAULT_THEME.bubbles),
    accent: t.accent ?? DEFAULT_THEME.accent,
    ink: t.ink ?? DEFAULT_THEME.ink,
    hemi: arr(t.hemi, DEFAULT_THEME.hemi),
    dir: arr(t.dir, DEFAULT_THEME.dir),
    exposure: Number.isFinite(Number(t.exposure)) ? Number(t.exposure) : DEFAULT_THEME.exposure,
    decor: t.decor ?? DEFAULT_THEME.decor,
    emoji: t.emoji ?? '',
  };
}

/**
 * Atmósfera para un entorno concreto combinando la geometría/luces base del
 * entorno con el humor (paleta) del episodio.
 */
export function atmosphereForEnv(themeInput, envId) {
  const theme = normalizeTheme(themeInput);
  const base = ENV_ATMOSPHERE[envId] ?? ENV_ATMOSPHERE.garden;
  const bgStops = theme.bg.map((h, i) => [i / Math.max(1, theme.bg.length - 1), h]);
  const dirPos = {
    garden: [-4.2, 8.5, 6.5],
    playhouse: [2.8, 7.2, 7.4],
    sky: [-3.5, 8.0, 6.0],
    finale: [4.4, 8.0, 6.0],
  }[envId] ?? [-4.2, 8.5, 6.5];
  return {
    background: bgStops,
    fog: { color: hexColor(theme.fog, base.fog.color), near: base.fog.near, far: base.fog.far },
    exposure: Number(theme.exposure) || base.exposure,
    hemi: {
      sky: hexColor(theme.hemi[0]),
      ground: hexColor(theme.hemi[1]),
      intensity: Number(theme.hemi[2]) || base.hemi.intensity,
    },
    dir: {
      color: hexColor(theme.dir[0]),
      intensity: Number(theme.dir[1]) || base.dir.intensity,
      pos: dirPos,
    },
    point: base.point,
  };
}
