// The sky colour model.
//
// The screen is read as a window onto the sky: the top edge is high up, the
// bottom edge is the horizon, and the horizontal axis runs east → west as if
// facing the equator. The sun's glow therefore enters on the left in the
// morning (northern hemisphere), climbs, and sets on the right.
//
// Clear-sky colours are keyframed by solar altitude — the single variable that
// decides most of what the sky looks like — and blended in OKLab. Weather then
// reshapes them: overcast flattens and greys, the CIE overcast sky is brighter
// at the zenith than at the horizon, rain darkens, snow brightens, fog turns
// everything milky, high cirrus catches the colour of a sunset long after the
// sun is gone. Moonlight lifts the night.

import { type MoonState } from './astro.js';
import { adjust, clamp01, hex, mix, sampleKeys, type Lab } from './color.js';
import { type SkyWeather } from './weather.js';

export interface SkyPalette {
  zenith: Lab;
  upper: Lab;
  /** Horizon away from the sun. */
  horizon: Lab;
  /** Horizon below the sun. */
  horizonSun: Lab;
  glow: Lab;
  glowStrength: number;
  glowRadius: number;
  /** Screen position of the sun: x 0 (left) … 1 (right), y 0 (top) … 1 (horizon); may lie outside. */
  sunX: number;
  sunY: number;
  /** 1 when the sun is in front of the viewer, −1 behind. */
  sunFacing: number;
  /** Anti-twilight arch (belt of Venus). */
  belt: Lab;
  beltStrength: number;
  cloudLit: Lab;
  cloudShade: Lab;
  cover: number;
  cloudOpacity: number;
  hazeColor: Lab;
  haze: number;
  fog: number;
  moonColor: Lab;
  moonX: number;
  moonY: number;
  moonStrength: number;
  wind: number;
}

type Key = {
  z: Lab; u: Lab; h: Lab; hs: Lab; g: Lab; gs: number; gr: number; b: Lab; bs: number;
};

const k = (
  at: number,
  z: string, u: string, h: string, hs: string, g: string,
  gs: number, gr: number, b: string, bs: number,
) => ({ at, v: { z: hex(z), u: hex(u), h: hex(h), hs: hex(hs), g: hex(g), gs, gr, b: hex(b), bs } as Key });

// prettier-ignore
const CLEAR = [
  //        zenith     upper      horizon    horiz.sun  glow       gs    gr    belt       bs
  k(-90,  '#03050b', '#060a15', '#0b1120', '#0c1222', '#151a2e', 0.00, 0.50, '#0b1120', 0.00),
  k(-18,  '#04060d', '#070b17', '#0c1323', '#0e1426', '#181c32', 0.00, 0.50, '#0c1323', 0.00),
  k(-14,  '#060a17', '#0a1124', '#121b35', '#19203c', '#2a2848', 0.12, 0.55, '#121b35', 0.00),
  k(-10,  '#0a1230', '#131f47', '#22325f', '#38365e', '#6a4562', 0.26, 0.55, '#22325f', 0.00),
  k(-6,   '#12204e', '#1f3572', '#3a4f88', '#7a5f86', '#c86a5a', 0.42, 0.52, '#4a5a8e', 0.08),
  k(-3.5, '#1a2d66', '#2f4c91', '#6d78aa', '#d4927e', '#f08a5a', 0.62, 0.54, '#b88aab', 0.40),
  k(-1,   '#26407e', '#4b69a8', '#b39dbb', '#f6ad78', '#ffa868', 0.85, 0.58, '#dba3b2', 0.50),
  k(1.5,  '#31528f', '#6383bd', '#cbb3bd', '#ffc488', '#ffcb8a', 0.88, 0.58, '#dfb7bf', 0.32),
  k(5,    '#3a62a3', '#7799cc', '#cdc7d4', '#fcd6a6', '#ffdca8', 0.78, 0.52, '#d8c8cc', 0.10),
  k(10,   '#406dae', '#85aad6', '#cadbec', '#f2e6d4', '#fff0d8', 0.55, 0.44, '#cadbec', 0.00),
  k(20,   '#3f72bb', '#86b2e0', '#c6dcef', '#dde8ef', '#fffaf0', 0.38, 0.35, '#c6dcef', 0.00),
  k(40,   '#3871c2', '#7fb0e6', '#c0dbf2', '#d2e5f3', '#ffffff', 0.32, 0.34, '#c0dbf2', 0.00),
  k(70,   '#336dc2', '#7aaee8', '#bcd9f3', '#cbe2f5', '#ffffff', 0.28, 0.32, '#bcd9f3', 0.00),
];

const c = (at: number, lit: string, shade: string, oc: string) => ({ at, v: [hex(lit), hex(shade), hex(oc)] as const });

// Cloud lighting by solar altitude: sunlit edge, shaded underside, and the
// flat grey of a complete overcast.
// prettier-ignore
const CLOUDS = [
  c(-90,  '#0f1320', '#090c15', '#0c0f17'),
  c(-14,  '#151a2b', '#0b0f1b', '#10131d'),
  c(-9,   '#2a2b44', '#141829', '#1a1d2b'),
  c(-6,   '#4c4462', '#22263a', '#2a2d3e'),
  c(-3.5, '#a8677a', '#3c3d56', '#45465a'),
  c(-1,   '#ec8d7c', '#5a5670', '#5e5c6c'),
  c(1.5,  '#ffb48a', '#6e6a80', '#74717c'),
  c(5,    '#ffd7ad', '#8a8796', '#8e8d96'),
  c(10,   '#fbeedd', '#a1a3b0', '#a4a6ae'),
  c(20,   '#f6f6f4', '#b1b7c2', '#b4b9c0'),
  c(45,   '#fbfbfb', '#bcc3cd', '#c4c9cf'),
];

const lerpKey = (a: Key, b: Key, t: number): Key => ({
  z: mix(a.z, b.z, t),
  u: mix(a.u, b.u, t),
  h: mix(a.h, b.h, t),
  hs: mix(a.hs, b.hs, t),
  g: mix(a.g, b.g, t),
  gs: a.gs + (b.gs - a.gs) * t,
  gr: a.gr + (b.gr - a.gr) * t,
  b: mix(a.b, b.b, t),
  bs: a.bs + (b.bs - a.bs) * t,
});

const lerpTriple = (
  a: readonly [Lab, Lab, Lab],
  b: readonly [Lab, Lab, Lab],
  t: number,
): readonly [Lab, Lab, Lab] => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

const MOONLIT = { z: hex('#111d38'), u: hex('#1a2a4c'), h: hex('#26375c') };
const CITY_GLOW = hex('#2a2119');
const SLATE = hex('#5b6472');

/** Where a body at (altitude, azimuth) lands on screen. */
export function project(altitude: number, azimuth: number, lat: number) {
  const facingAz = lat >= 0 ? 180 : 0;
  let rel = azimuth - facingAz;
  rel = ((rel + 540) % 360) - 180;
  const r = (rel * Math.PI) / 180;
  return {
    x: 0.5 + 0.42 * Math.sin(r),
    // The view spans the horizon (y = 1) up to ~55° (y = 0).
    y: 1 - altitude / 55,
    facing: Math.cos(r),
  };
}

export interface SkyModelInput {
  sunAltitude: number;
  sunAzimuth: number;
  lat: number;
  /** After solar noon. */
  evening: boolean;
  moon: MoonState;
  weather: SkyWeather;
  vibrance: number;
  /**
   * Horizontal position of the sun, 0..1. Defaults to an azimuth projection;
   * computeSky passes one from the hour angle so the sun always crosses the
   * screen in front of the viewer, whatever the season.
   */
  sunX?: number;
}

export function skyPalette(input: SkyModelInput): SkyPalette {
  const { sunAltitude: alt, weather: w } = input;
  const key = sampleKeys(CLEAR, alt, lerpKey);
  let { z, u, h, hs, g, gs, gr, b, bs } = key;

  // Mornings are paler and cooler, evenings warmer and denser (more aerosol).
  const nearHorizon = smooth(14, 2, alt);
  if (nearHorizon > 0) {
    const ev = input.evening;
    const amt = nearHorizon;
    const warm = { chroma: ev ? 1 + 0.12 * amt : 1 - 0.1 * amt, hue: ev ? -7 * amt : 3 * amt };
    hs = adjust(hs, warm);
    g = adjust(g, warm);
    b = adjust(b, { chroma: ev ? 1 + 0.08 * amt : 0.95, hue: ev ? -4 * amt : 4 * amt });
    if (!ev) h = adjust(h, { hue: -6 * amt, chroma: 0.95 });
  }

  // --- sun & moon on screen ---
  const projected = project(alt, input.sunAzimuth, input.lat);
  const sp = input.sunX == null ? projected : { x: input.sunX, y: projected.y, facing: 1 };
  gs *= 0.72 + 0.28 * Math.max(0, sp.facing);

  // --- clouds ---
  const ck = sampleKeys(CLOUDS, alt, lerpTriple);
  const ckHigh = sampleKeys(CLOUDS, alt + 3.5, lerpTriple); // high cloud stays lit after sunset
  let cloudLit = mix(ck[0], adjust(ckHigh[0], { chroma: 1.15 }), w.high);
  let cloudShade = mix(ck[1], ckHigh[1], w.high * 0.5);
  let oc = ck[2];

  const night = smooth(-5, -12, alt);
  const daylight = smooth(-6, 12, alt);

  // Moonlight.
  const mp = project(input.moon.altitude, input.moon.azimuth, input.lat);
  const moonUp = clamp01(Math.sin((Math.max(0, input.moon.altitude) * Math.PI) / 180) * 1.6);
  const moonLight = input.moon.illumination * moonUp * night;
  if (moonLight > 0) {
    const lift = moonLight * 0.5 * (1 - 0.4 * w.overcast);
    z = mix(z, MOONLIT.z, lift);
    u = mix(u, MOONLIT.u, lift);
    h = mix(h, MOONLIT.h, lift);
    hs = mix(hs, MOONLIT.h, lift);
    cloudLit = mix(cloudLit, hex('#5d6680'), moonLight * 0.6);
    oc = adjust(oc, { light: 0.04 * moonLight });
  }

  // Overcast nights over towns glow faintly brown from street lighting.
  oc = mix(oc, CITY_GLOW, 0.3 * night * w.overcast);

  // Precipitation and storms darken and cool the cloud base; snow brightens it.
  if (w.rain + w.storm > 0) {
    const d = 0.22 * w.rain + 0.32 * w.storm;
    oc = mix(adjust(oc, { light: -d * (0.35 + 0.65 * daylight) * oc[0] }), mix(SLATE, oc, 0.5), 0.25 * daylight * (w.rain + w.storm));
    cloudShade = adjust(cloudShade, { light: -d * 0.6 * cloudShade[0] });
    cloudLit = mix(cloudLit, oc, 0.35 * (w.rain + w.storm));
  }
  if (w.snow > 0) {
    oc = adjust(oc, { light: 0.07 * w.snow * daylight, chroma: 1 - 0.5 * w.snow, hue: 0 });
    oc = mix(oc, hex('#d7dde4'), 0.25 * w.snow * daylight);
    cloudShade = mix(cloudShade, oc, 0.4 * w.snow);
  }

  // --- overcast flattening ---
  const flat = smooth(0.5, 1, w.overcast) * (0.6 + 0.4 * w.opacity);
  if (flat > 0) {
    // CIE overcast sky: zenith up to ~3× the horizon luminance.
    const dayAmt = daylight;
    const zen = adjust(oc, { light: 0.05 * dayAmt });
    const hor = adjust(oc, { light: -0.04 * dayAmt });
    z = mix(z, zen, flat);
    u = mix(u, oc, flat);
    h = mix(h, hor, flat);
    // A hint of warmth survives on the sun side at dawn and dusk.
    hs = mix(hs, mix(hor, hs, 0.18 * smooth(-8, 2, alt) * smooth(14, 4, alt)), flat);
    b = mix(b, hor, flat);
    bs *= 1 - flat;
    cloudLit = mix(cloudLit, adjust(oc, { light: 0.06 * dayAmt }), flat * 0.6);
  }
  // Clouds veil the glow: the disc disappears and its light spreads out.
  const veil = clamp01(w.cover * w.opacity);
  g = mix(g, cloudLit, veil * 0.6);
  gs *= 1 - 0.78 * smooth(0.3, 1, veil);
  gr *= 1 + 0.9 * veil;
  // High cloud at a low sun spreads the colour across the sky instead.
  const blaze = w.high * clamp01(w.cover * 1.4) * smooth(-7, -1.5, alt) * smooth(12, 3, alt) * (1 - smooth(0.6, 0.95, w.overcast));
  if (blaze > 0) {
    cloudLit = adjust(cloudLit, { chroma: 1 + 0.35 * blaze });
    bs = Math.max(bs, 0.3 * blaze);
  }

  // --- fog ---
  const fogColor = mix(adjust(oc, { light: 0.06 * daylight + 0.01, chroma: 0.6 }), adjust(g, { chroma: 0.5 }), 0.12 * daylight);
  if (w.fog > 0) {
    const f = w.fog * 0.85;
    z = mix(z, fogColor, f * 0.8);
    u = mix(u, fogColor, f);
    h = mix(h, fogColor, f);
    hs = mix(hs, mix(fogColor, g, 0.2 * daylight), f);
    b = mix(b, fogColor, f);
    bs *= 1 - w.fog;
    gs *= 1 - 0.55 * w.fog;
    gr *= 1 + 1.6 * w.fog;
  }

  const hazeColor = mix(adjust(h, { light: 0.07 * daylight + 0.01, chroma: 0.55 }), fogColor, w.fog);

  // --- vibrance ---
  const vib = (x: Lab) => adjust(x, { chroma: input.vibrance });
  const palette: SkyPalette = {
    zenith: vib(z),
    upper: vib(u),
    horizon: vib(h),
    horizonSun: vib(hs),
    glow: vib(g),
    glowStrength: clamp01(gs),
    glowRadius: gr,
    sunX: sp.x,
    sunY: sp.y,
    sunFacing: sp.facing,
    belt: vib(b),
    beltStrength: clamp01(bs),
    cloudLit: vib(cloudLit),
    cloudShade: vib(cloudShade),
    cover: clamp01(w.cover),
    cloudOpacity: clamp01(w.opacity * (1 - 0.5 * w.fog)),
    hazeColor: vib(hazeColor),
    haze: clamp01(w.haze + 0.5 * w.rain + 0.3 * w.snow),
    fog: clamp01(w.fog),
    moonColor: hex('#dfe5f0'),
    moonX: mp.x,
    moonY: mp.y,
    moonStrength: clamp01(moonLight * 0.35 * (1 - 0.6 * w.overcast)),
    wind: w.wind,
  };
  return palette;
}
