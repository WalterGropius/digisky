// The brightest stars, where they really are. Right ascension (hours),
// declination (degrees) and visual magnitude, epoch J2000: precession moves
// them by about a third of a degree by now, which nobody will notice.

import { equatorialPosition } from './astro.js';
import { clamp01 } from './color.js';
import { project, type SkyPalette } from './sky.js';

// prettier-ignore
const CATALOGUE: readonly (readonly [name: string, ra: number, dec: number, mag: number])[] = [
  ['Sirius', 6.752, -16.72, -1.46], ['Canopus', 6.399, -52.7, -0.74], ['Rigil Kentaurus', 14.66, -60.83, -0.27],
  ['Arcturus', 14.261, 19.18, -0.05], ['Vega', 18.616, 38.78, 0.03], ['Capella', 5.278, 46, 0.08],
  ['Rigel', 5.242, -8.2, 0.13], ['Procyon', 7.655, 5.22, 0.34], ['Achernar', 1.629, -57.24, 0.46],
  ['Betelgeuse', 5.919, 7.41, 0.5], ['Hadar', 14.064, -60.37, 0.61], ['Altair', 19.846, 8.87, 0.76],
  ['Acrux', 12.443, -63.1, 0.76], ['Aldebaran', 4.599, 16.51, 0.86], ['Antares', 16.49, -26.43, 0.96],
  ['Spica', 13.42, -11.16, 0.97], ['Pollux', 7.755, 28.03, 1.14], ['Fomalhaut', 22.961, -29.62, 1.16],
  ['Deneb', 20.69, 45.28, 1.25], ['Mimosa', 12.795, -59.69, 1.25], ['Regulus', 10.139, 11.97, 1.35],
  ['Adhara', 6.977, -28.97, 1.5], ['Castor', 7.577, 31.89, 1.58], ['Gacrux', 12.519, -57.11, 1.63],
  ['Shaula', 17.56, -37.1, 1.63], ['Bellatrix', 5.418, 6.35, 1.64], ['Elnath', 5.438, 28.61, 1.65],
  ['Alnilam', 5.604, -1.2, 1.69], ['Alnitak', 5.679, -1.94, 1.77], ['Mintaka', 5.533, -0.3, 2.23],
  ['Saiph', 5.796, -9.67, 2.06], ['Meissa', 5.586, 9.93, 3.33], ['Miaplacidus', 9.22, -69.72, 1.69],
  ['Alioth', 12.9, 55.96, 1.77], ['Dubhe', 11.062, 61.75, 1.79], ['Merak', 11.031, 56.38, 2.37],
  ['Phecda', 11.897, 53.69, 2.44], ['Megrez', 12.257, 57.03, 3.31], ['Mizar', 13.399, 54.93, 2.04],
  ['Alkaid', 13.792, 49.31, 1.86], ['Mirfak', 3.405, 49.86, 1.79], ['Algol', 3.136, 40.96, 2.12],
  ['Wezen', 7.14, -26.39, 1.84], ['Mirzam', 6.378, -17.96, 1.98], ['Kaus Australis', 18.403, -34.38, 1.85],
  ['Nunki', 18.921, -26.3, 2.05], ['Sargas', 17.622, -43, 1.87], ['Dschubba', 16.006, -22.62, 2.32],
  ['Acrab', 16.091, -19.81, 2.62], ['Menkalinan', 5.992, 44.95, 1.9], ['Alhena', 6.629, 16.4, 1.92],
  ['Polaris', 2.53, 89.26, 1.98], ['Kochab', 14.845, 74.16, 2.08], ['Alphard', 9.46, -8.66, 1.98],
  ['Hamal', 2.12, 23.46, 2], ['Diphda', 0.727, -17.99, 2.02], ['Alpheratz', 0.14, 29.09, 2.06],
  ['Mirach', 1.162, 35.62, 2.05], ['Scheat', 23.063, 28.08, 2.42], ['Markab', 23.079, 15.21, 2.49],
  ['Algenib', 0.22, 15.18, 2.83], ['Enif', 21.736, 9.88, 2.39], ['Rasalhague', 17.582, 12.56, 2.07],
  ['Eltanin', 17.943, 51.49, 2.23], ['Alphecca', 15.578, 26.71, 2.23], ['Denebola', 11.818, 14.57, 2.13],
  ['Algieba', 10.333, 19.84, 2.08], ['Zosma', 11.235, 20.52, 2.56], ['Sadr', 20.37, 40.26, 2.23],
  ['Gienah', 20.77, 33.97, 2.48], ['Fawaris', 19.75, 45.13, 2.87], ['Albireo', 19.512, 27.96, 3.08],
  ['Tarazed', 19.771, 10.61, 2.72], ['Schedar', 0.675, 56.54, 2.24], ['Caph', 0.153, 59.15, 2.27],
  ['Navi', 0.945, 60.72, 2.47], ['Ruchbah', 1.43, 60.24, 2.68], ['Alcyone', 3.791, 24.11, 2.87],
];

export interface Star {
  name: string;
  /** Screen position, as for the sun and moon: x 0..1, y 0 (top) … 1 (horizon). */
  x: number;
  y: number;
  magnitude: number;
  /** 0..1, after dusk, cloud, fog, moonlight and thick air near the horizon. */
  brightness: number;
}

/** The stars in view right now; none by day or under a closed sky. */
export function starsInView(date: Date, lat: number, lon: number, sunAltitude: number, sky: SkyPalette): Star[] {
  const clear = clamp01(1 - 1.25 * sky.cover * sky.cloudOpacity) ** 1.5 * (1 - sky.fog) * (1 - sky.moonStrength);
  if (sunAltitude > -5 || clear < 0.03) return [];
  const out: Star[] = [];
  for (const [name, ra, dec, magnitude] of CATALOGUE) {
    // Sirius comes out in the blue hour, the faintest wait for full night.
    const dusk = clamp01((-6 - 2.2 * (magnitude + 1.5) - sunAltitude) / 3 + 0.5);
    if (dusk === 0) continue;
    const p = equatorialPosition(date, lat, lon, ra, dec);
    const at = project(p.altitude, p.azimuth, lat);
    if (p.altitude <= 0 || at.y < 0 || at.facing <= 0) continue;
    const brightness = dusk * clear * clamp01(p.altitude / 12) * clamp01(1 - (magnitude + 0.5) * 0.17);
    if (brightness > 0.02) out.push({ name, x: at.x, y: at.y, magnitude, brightness });
  }
  return out;
}
