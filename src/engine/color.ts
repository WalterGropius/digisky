// Colour maths. Everything is blended in OKLab (perceptually even), and only
// converted to sRGB at the edges. A colour is an OKLab triple [L, a, b].

export type Lab = readonly [number, number, number];
export type RGB = readonly [number, number, number]; // gamma-encoded sRGB, 0..1

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.sign(c) * Math.abs(c) ** (1 / 2.4) - 0.055;

export function linearRgbToOklab(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToLinearRgb([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function hex(h: string): Lab {
  const s = h.replace('#', '');
  const full = s.length === 3 ? s.replace(/./g, (c) => c + c) : s;
  const n = parseInt(full, 16);
  return rgbToLab([((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
}

export function rgbToLab([r, g, b]: RGB): Lab {
  return linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
}

const inRange = (c: number) => c >= -1e-4 && c <= 1 + 1e-4;
const inGamut = (rgb: RGB) => inRange(rgb[0]) && inRange(rgb[1]) && inRange(rgb[2]);

/** OKLab → linear sRGB, mapping out-of-gamut colours by reducing chroma. */
function labToLinear(lab: Lab): RGB {
  let lin = oklabToLinearRgb(lab);
  if (!inGamut(lin)) {
    const [L, a, b] = lab;
    const Lc = clamp01(L);
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinearRgb([Lc, a * mid, b * mid]))) lo = mid;
      else hi = mid;
    }
    lin = oklabToLinearRgb([Lc, a * lo, b * lo]);
  }
  return lin;
}

/** OKLab → gamma sRGB, mapping out-of-gamut colours by reducing chroma. */
export function labToRgb(lab: Lab): RGB {
  const lin = labToLinear(lab);
  return [clamp01(linearToSrgb(lin[0])), clamp01(linearToSrgb(lin[1])), clamp01(linearToSrgb(lin[2]))];
}

export function toHex(lab: Lab): string {
  const [r, g, b] = labToRgb(lab);
  const to = (c: number) => Math.round(c * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function toRgbString(lab: Lab, alpha = 1): string {
  const [r, g, b] = labToRgb(lab);
  const c = (x: number) => Math.round(x * 255);
  return alpha >= 1 ? `rgb(${c(r)} ${c(g)} ${c(b)})` : `rgb(${c(r)} ${c(g)} ${c(b)} / ${+alpha.toFixed(3)})`;
}

export function mix(a: Lab, b: Lab, t: number): Lab {
  const u = clamp01(t);
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

export interface LCH {
  L: number;
  C: number;
  h: number; // degrees
}

export function toLch([L, a, b]: Lab): LCH {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return { L, C: Math.hypot(a, b), h: h < 0 ? h + 360 : h };
}

export function fromLch({ L, C, h }: LCH): Lab {
  const r = (h * Math.PI) / 180;
  return [L, C * Math.cos(r), C * Math.sin(r)];
}

export function lch(L: number, C: number, h: number): Lab {
  return fromLch({ L, C, h });
}

/** Scale chroma, optionally rotate hue and shift lightness. */
export function adjust(c: Lab, { chroma = 1, hue = 0, light = 0 }: { chroma?: number; hue?: number; light?: number }): Lab {
  const x = toLch(c);
  return fromLch({ L: x.L + light, C: Math.max(0, x.C * chroma), h: x.h + hue });
}

export function withLightness(c: Lab, L: number): Lab {
  return [L, c[1], c[2]];
}

/** WCAG relative luminance. */
export function luminance(c: Lab): number {
  const [r, g, b] = labToLinear(c);
  return 0.2126 * clamp01(r) + 0.7152 * clamp01(g) + 0.0722 * clamp01(b);
}

export function contrast(a: Lab, b: Lab): number {
  return luminanceContrast(luminance(a), luminance(b));
}

/** WCAG contrast of two relative luminances. */
export function luminanceContrast(la: number, lb: number): number {
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Move `fg` lightness away from `bg` until the WCAG contrast reaches `target`
 * (or the end of the lightness range is hit).
 */
export function ensureContrast(fg: Lab, bg: Lab, target: number, direction?: 'lighter' | 'darker'): Lab {
  if (contrast(fg, bg) >= target) return fg;
  const dir = direction ?? (luminance(bg) > 0.18 ? 'darker' : 'lighter');
  let lo = fg[0];
  let hi = dir === 'darker' ? 0 : 1;
  if (contrast(withLightness(fg, hi), bg) < target) return withLightness(fg, hi);
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(withLightness(fg, mid), bg) >= target) hi = mid;
    else lo = mid;
  }
  return withLightness(fg, hi);
}

/** Linear interpolation over keyframes sorted by `at`. */
export function sampleKeys<T>(keys: readonly { at: number; v: T }[], x: number, lerp: (a: T, b: T, t: number) => T): T {
  if (x <= keys[0].at) return keys[0].v;
  const last = keys[keys.length - 1];
  if (x >= last.at) return last.v;
  for (let i = 1; i < keys.length; i++) {
    const k1 = keys[i];
    if (x <= k1.at) {
      const k0 = keys[i - 1];
      return lerp(k0.v, k1.v, (x - k0.at) / (k1.at - k0.at));
    }
  }
  return last.v;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export { clamp01 };
