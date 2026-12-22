// From sky to interface: the circadian "ember" filter and the UI tokens.
//
// The ember filter is the lamp's amber channel translated to a screen: every
// colour keeps its luminance but is re-rendered as firelight on a 1050–2000 K
// blackbody ramp — no blue, as little green as possible. It is blended in by
// the lamp's warmth (the share of light coming from the amber channel), so the
// interface warms through the evening exactly as the lamp would, and returns
// to the real sky colours at dawn.

import {
  adjust,
  clamp01,
  contrast,
  lch,
  linearRgbToOklab,
  luminance,
  luminanceContrast,
  mix,
  oklabToLinearRgb,
  srgbToLinear,
  toHex,
  toLch,
  toRgbString,
  type Lab,
} from './color.js';
import { type SkyPalette } from './sky.js';
import { type SkyWeather } from './weather.js';

const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** Gamma sRGB of a blackbody (Tanner Helland's fit), for T ≤ 6600 K. */
function blackbody(T: number): [number, number, number] {
  const t = T / 100;
  const g = clamp01((99.4708025861 * Math.log(t) - 161.1195681661) / 255);
  const b = t <= 19 ? 0 : clamp01((138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255);
  return [1, g, b];
}

/**
 * Re-render a colour as amber light of the same luminance, scaled by `dim`
 * and softly limited to `ceiling` (night mode is a dim room, not an orange
 * screen).
 */
export function ember(c: Lab, dim = 1, ceiling = Infinity): Lab {
  const lin = oklabToLinearRgb(c).map((v) => Math.max(0, v));
  let Y = (0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]) * dim;
  if (Number.isFinite(ceiling)) Y = ceiling * (1 - Math.exp(-Y / ceiling));
  const T = 1050 + 950 * smooth(0.05, 0.8, c[0]);
  const bb = blackbody(T).map(srgbToLinear);
  const Ybb = 0.2126 * bb[0] + 0.7152 * bb[1] + 0.0722 * bb[2];
  const k = Math.min(1, Y / Ybb);
  return linearRgbToOklab(bb[0] * k, bb[1] * k, bb[2] * k);
}

export type ColorFilter = (c: Lab) => Lab;

/** Mixes the ember rendering in by `warmth`; backgrounds pass a `ceiling`. */
export function circadianFilter(warmth: number, dim: number, ceiling = Infinity): ColorFilter {
  if (warmth <= 0.001) return (c) => c;
  const d = 1 + (dim - 1) * warmth;
  return (c) => mix(c, ember(c, d, ceiling), warmth);
}

export function filterPalette(p: SkyPalette, f: ColorFilter): SkyPalette {
  return {
    ...p,
    zenith: f(p.zenith),
    upper: f(p.upper),
    horizon: f(p.horizon),
    horizonSun: f(p.horizonSun),
    glow: f(p.glow),
    belt: f(p.belt),
    cloudLit: f(p.cloudLit),
    cloudShade: f(p.cloudShade),
    hazeColor: f(p.hazeColor),
    moonColor: f(p.moonColor),
  };
}

/** The dominant colour of the sky behind content. */
export function averageSky(p: SkyPalette): Lab {
  const sky: Lab = [
    p.zenith[0] * 0.25 + p.upper[0] * 0.4 + p.horizon[0] * 0.2 + p.horizonSun[0] * 0.15,
    p.zenith[1] * 0.25 + p.upper[1] * 0.4 + p.horizon[1] * 0.2 + p.horizonSun[1] * 0.15,
    p.zenith[2] * 0.25 + p.upper[2] * 0.4 + p.horizon[2] * 0.2 + p.horizonSun[2] * 0.15,
  ];
  const cloud = mix(p.cloudShade, p.cloudLit, 0.45);
  return mix(mix(sky, cloud, p.cover * p.cloudOpacity * 0.45), p.hazeColor, p.fog * 0.6);
}

/**
 * Walk lightness from `from` towards `to` and return the first colour (made
 * by `make`) that satisfies `ok`, or the end of the range.
 */
function searchLightness(make: (L: number) => Lab, ok: (c: Lab) => boolean, from: number, to: number): Lab {
  if (ok(make(from))) return make(from);
  if (!ok(make(to))) return make(to);
  let lo = from;
  let hi = to;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (ok(make(m))) hi = m;
    else lo = m;
  }
  return make(hi);
}

/**
 * Find the lightness (searched *through* the filter, which may dim) at which
 * `fg` reaches `target` contrast against every background.
 */
function ensureAll(fg: Lab, bgs: Lab[], target: number, dir: 'lighter' | 'darker', f: ColorFilter): Lab {
  const lums = bgs.map(luminance);
  const ok = (c: Lab) => {
    const l = luminance(c);
    return lums.every((bg) => luminanceContrast(l, bg) >= target);
  };
  const at = (L: number) => f([L, fg[1], fg[2]]);
  const start = f(fg);
  if (ok(start)) return start;
  let lo = fg[0];
  let hi = dir === 'darker' ? 0 : 1;
  if (!ok(at(hi))) return at(hi);
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (ok(at(mid))) hi = mid;
    else lo = mid;
  }
  return at(hi);
}

export interface ThemeContext {
  sunAltitude: number;
  weather: SkyWeather;
  warmth: number;
  filter: ColorFilter;
  textFilter?: ColorFilter;
}

export interface ThemeTokens {
  scheme: 'light' | 'dark';
  colors: {
    bg: string;
    ink: string;
    inkMuted: string;
    inkFaint: string;
    surface: string;
    surfaceRaised: string;
    surfaceSolid: string;
    line: string;
    accent: string;
    accentInk: string;
    shadow: string;
    zenith: string;
    upper: string;
    horizon: string;
    horizonSun: string;
    glow: string;
  };
  gradient: string;
  /** CSS custom properties, ready to assign. */
  vars: Record<string, string>;
}

export function buildTheme(p: SkyPalette, ctx: ThemeContext): ThemeTokens {
  const f = ctx.filter;
  const tf = ctx.textFilter ?? f;
  const bg = averageSky(p);
  const mid = mix(p.upper, mix(p.horizon, p.horizonSun, 0.4), 0.5);
  const skyHue = toLch(p.upper).h;

  const darkInk = tf(lch(0.22, 0.03, skyHue));
  const lightInk = tf(lch(0.975, 0.012, skyHue));
  const light = contrast(darkInk, bg) >= contrast(lightInk, bg);
  const scheme: ThemeTokens['scheme'] = light ? 'light' : 'dark';
  const dir = light ? 'darker' : 'lighter';

  // Text straight on the sky: as strong as the sky allows (a mid-toned
  // twilight sky caps any colour at ~4.6:1).
  let ink = ensureAll(light ? darkInk : lightInk, [bg, mid], 7, dir, tf);
  // In night mode, amber text glows rather than blazes: cap it near 9:1.
  const capAt = 21 - 12 * smooth(0.4, 1, ctx.warmth);
  if (!light && contrast(ink, bg) > capAt) {
    const from = ink;
    ink = searchLightness((L) => tf([L, from[1], from[2]]), (c) => contrast(c, bg) >= capAt, 0, from[0]);
  }

  // Glass surfaces tinted by the sky. Where the sky is mid-toned the glass
  // leans away from the ink — darker or lighter, more opaque — until text on
  // it reaches 7:1.
  const baseTint = light ? mix(p.upper, lch(0.99, 0.005, skyHue), 0.78) : mix(bg, lightInk, 0.16);
  const extremeTint = light ? lch(0.985, 0.006, skyHue) : lch(0.13, 0.025, skyHue);
  const baseAlpha = light ? 0.52 : 0.42;
  const glass = (s: number) => {
    const tint = f(mix(baseTint, extremeTint, s));
    const alpha = baseAlpha + (0.82 - baseAlpha) * s;
    return { tint, alpha, solid: mix(bg, tint, alpha + 0.1) };
  };
  let surface = glass(0);
  if (contrast(ink, surface.solid) < 7) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 16; i++) {
      const m = (lo + hi) / 2;
      if (contrast(ink, glass(m).solid) >= 7) hi = m;
      else lo = m;
    }
    surface = glass(hi);
  }
  const surfaceTint = surface.tint;
  const surfaceAlpha = surface.alpha;
  const surfaceSolid = surface.solid;
  const raisedSolid = mix(bg, surfaceTint, Math.max(0.86, surfaceAlpha + 0.1));

  let inkMuted = ensureAll(mix(ink, surfaceSolid, 0.32), [surfaceSolid], 4.6, dir, tf);
  if (contrast(inkMuted, bg) < 3.2) inkMuted = ensureAll(inkMuted, [bg], 3.2, dir, tf);
  const inkFaint = ensureAll(mix(ink, surfaceSolid, 0.52), [surfaceSolid], 3.1, dir, tf);

  // Accent: the sky's own blue by day, the glow's colour at golden and blue
  // hour, moonlit periwinkle at night; quieter under cloud.
  const alt = ctx.sunAltitude;
  const veil = ctx.weather.overcast;
  const dayAccent = lch(0.56, 0.15, toLch(p.zenith).h);
  const nightAccent = lch(0.74, 0.085, 268);
  const g = toLch(p.glow);
  const warmAccent = lch(0.72, Math.max(0.13, g.C * 1.2), g.h);
  const warmShare = smooth(-8, -3, alt) * smooth(13, 4, alt) * (1 - 0.7 * veil);
  const base = toLch(adjust(mix(mix(nightAccent, dayAccent, smooth(-9, 3, alt)), warmAccent, warmShare), { chroma: 1 - 0.5 * veil }));
  // Darkening a warm colour at constant hue turns it brown; let it travel
  // towards burnt orange instead, as firelight does.
  const isWarm = warmShare > 0.3 && base.h > 25 && base.h < 115;
  const accentAt = (L: number): Lab => {
    const darker = Math.max(0, base.L - L);
    const hue = isWarm ? base.h - (base.h - 40) * Math.min(1, darker / 0.28) : base.h;
    const C = isWarm ? Math.max(base.C, 0.16) : base.C;
    return tf(lch(L, C, hue));
  };
  const solidLum = luminance(surfaceSolid);
  const bgLum = luminance(bg);
  const accentOk = (c: Lab) => {
    const l = luminance(c);
    return luminanceContrast(l, solidLum) >= 3 && luminanceContrast(l, bgLum) >= 3;
  };
  let accent = accentAt(base.L);
  if (!accentOk(accent)) accent = searchLightness(accentAt, accentOk, base.L, light ? 0 : 1);
  const accentDark = tf(lch(0.2, 0.03, toLch(accent).h));
  const accentLight = tf(lch(0.985, 0.01, toLch(accent).h));
  let accentInk = contrast(accentDark, accent) >= contrast(accentLight, accent) ? accentDark : accentLight;
  if (contrast(accentInk, accent) < 4.5) {
    const away = luminance(accentInk) > luminance(accent) ? 0 : 1;
    accent = searchLightness(accentAt, (c) => contrast(c, accentInk) >= 4.5, toLch(accent).L, away);
  }
  accentInk = tf(accentInk);

  const shadow = light ? f(lch(0.3, 0.05, toLch(p.zenith).h)) : f(lch(0.05, 0.01, skyHue));
  const lineAlpha = light ? 0.16 : 0.14;

  const gradient = cssGradient(p);
  const colors = {
    bg: toHex(bg),
    ink: toHex(ink),
    inkMuted: toHex(inkMuted),
    inkFaint: toHex(inkFaint),
    surface: toRgbString(surfaceTint, surfaceAlpha),
    surfaceRaised: toRgbString(raisedSolid, 0.86),
    surfaceSolid: toHex(surfaceSolid),
    line: toRgbString(ink, lineAlpha),
    accent: toHex(accent),
    accentInk: toHex(accentInk),
    shadow: toRgbString(shadow, light ? 0.22 : 0.45),
    zenith: toHex(p.zenith),
    upper: toHex(p.upper),
    horizon: toHex(p.horizon),
    horizonSun: toHex(p.horizonSun),
    glow: toHex(p.glow),
  };

  const vars: Record<string, string> = {
    '--sky-zenith': colors.zenith,
    '--sky-upper': colors.upper,
    '--sky-horizon': colors.horizon,
    '--sky-horizon-sun': colors.horizonSun,
    '--sky-glow': colors.glow,
    '--sky-bg': colors.bg,
    '--sky-gradient': gradient,
    '--sky-ink': colors.ink,
    '--sky-ink-muted': colors.inkMuted,
    '--sky-ink-faint': colors.inkFaint,
    '--sky-surface': colors.surface,
    '--sky-surface-raised': colors.surfaceRaised,
    '--sky-surface-solid': colors.surfaceSolid,
    '--sky-line': colors.line,
    '--sky-accent': colors.accent,
    '--sky-accent-ink': colors.accentInk,
    '--sky-shadow': colors.shadow,
    '--sky-warmth': ctx.warmth.toFixed(3),
  };

  return { scheme, colors, gradient, vars };
}

/** A layered CSS approximation of the shader, for fallbacks and exports. */
export function cssGradient(p: SkyPalette): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const gx = pct(p.sunX);
  const gy = pct(Math.min(1.25, p.sunY) * 0.8); // horizon at 80 % of the height, as in the shader
  const antiX = pct(1 - p.sunX);
  const gr = Math.round(p.glowRadius * 130);
  const cloud = mix(p.cloudShade, p.cloudLit, 0.5);
  const veil = p.cover * p.cloudOpacity;
  const layers = [
    `radial-gradient(${gr}% ${Math.round(gr * 0.9)}% at ${gx} ${gy}, ${toRgbString(p.glow, +(p.glowStrength * 0.85).toFixed(3))}, ${toRgbString(p.glow, 0)} 70%)`,
    `radial-gradient(80% 38% at ${antiX} 70%, ${toRgbString(p.belt, +(p.beltStrength * 0.8).toFixed(3))}, ${toRgbString(p.belt, 0)} 70%)`,
    `radial-gradient(130% 60% at ${gx} 92%, ${toRgbString(p.horizonSun, 0.9)}, ${toRgbString(p.horizonSun, 0)} 72%)`,
    `linear-gradient(180deg, ${toRgbString(mix(p.zenith, cloud, veil * 0.5))} 0%, ${toRgbString(mix(p.upper, cloud, veil * 0.45))} 40%, ${toRgbString(mix(p.horizon, p.hazeColor, p.haze * 0.5 + p.fog * 0.4))} 80%)`,
  ];
  return layers.join(', ');
}
