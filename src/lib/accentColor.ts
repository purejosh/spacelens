import type { ThemeMode } from '../types/disk';

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface HSL {
  h: number;
  s: number;
  l: number;
}

export interface AccentPalette {
  accent: string;
  soft: string;
  border: string;
  text: string;
}

function parseHex(hex: string): RGB | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function relativeLuminance({ r, g, b }: RGB): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
        break;
      case gn:
        h = ((bn - rn) / d + 2) / 6;
        break;
      default:
        h = ((rn - gn) / d + 4) / 6;
        break;
    }
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToRgb({ h, s, l }: HSL): RGB {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

function toHex({ r, g, b }: RGB): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Adjust a color's HSL lightness until it satisfies the target WCAG contrast ratio
 * against the surface color (or return null if it cannot meet minimum contrast).
 */
function ensureContrast(base: RGB, surface: RGB, minRatio: number, darken: boolean): RGB | null {
  if (contrastRatio(base, surface) >= minRatio) return base;
  const hsl = rgbToHsl(base);
  // Keep desaturated greys tasteful by gently keeping saturation bounded.
  const sat = Math.max(20, Math.min(82, hsl.s));
  for (let step = 1; step <= 20; step++) {
    const l = darken ? Math.max(12, hsl.l - step * 3.5) : Math.min(88, hsl.l + step * 3.5);
    const candidate = hslToRgb({ h: hsl.h, s: sat, l });
    if (contrastRatio(candidate, surface) >= minRatio) {
      return candidate;
    }
  }
  return null;
}

/**
 * Compute an accessible accent palette for the given theme mode from a raw `#RRGGBB`
 * Windows accent color. Returns `null` if input is invalid or fails contrast fallback.
 */
export function buildAccentPalette(rawHex: string, theme: ThemeMode): AccentPalette | null {
  const rgb = parseHex(rawHex);
  if (!rgb) return null;

  const isLight = theme === 'light';
  const surface = isLight ? { r: 248, g: 250, b: 252 } : { r: 24, g: 30, b: 40 };

  const uiAccent = ensureContrast(rgb, surface, 3.0, isLight);
  const textAccent = ensureContrast(rgb, surface, 4.5, isLight);
  if (!uiAccent || !textAccent) return null;

  return {
    accent: toHex(uiAccent),
    soft: `rgba(${uiAccent.r}, ${uiAccent.g}, ${uiAccent.b}, ${isLight ? 0.13 : 0.17})`,
    border: `rgba(${uiAccent.r}, ${uiAccent.g}, ${uiAccent.b}, ${isLight ? 0.3 : 0.38})`,
    text: toHex(textAccent),
  };
}

/**
 * Apply or clear the startup-synced accent CSS variables on `document.documentElement`.
 */
export function applyAccentPalette(rawHex: string | null, theme: ThemeMode): void {
  const root = document.documentElement;
  if (!rawHex || (theme !== 'light' && theme !== 'dark')) {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--accent-soft');
    root.style.removeProperty('--accent-border');
    root.style.removeProperty('--accent-text');
    return;
  }
  const palette = buildAccentPalette(rawHex, theme);
  if (!palette) {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--accent-soft');
    root.style.removeProperty('--accent-border');
    root.style.removeProperty('--accent-text');
    return;
  }
  root.style.setProperty('--accent', palette.accent);
  root.style.setProperty('--accent-soft', palette.soft);
  root.style.setProperty('--accent-border', palette.border);
  root.style.setProperty('--accent-text', palette.text);
}
