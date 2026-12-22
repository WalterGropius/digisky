// Sun and moon positions, rise/set times and moon phase.
// Formulas follow SunCalc (c) 2011-2015 Vladimir Agafonkin, BSD-2-Clause,
// which in turn follows https://aa.quae.nl/en/reken/zonpositie.html.
// Accuracy is about a minute for event times, plenty for colour.

const PI = Math.PI;
const rad = PI / 180;
const dayMs = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const e = rad * 23.4397; // obliquity of the Earth

const toJulian = (date: Date) => date.getTime() / dayMs - 0.5 + J1970;
const fromJulian = (j: number) => new Date((j + 0.5 - J1970) * dayMs);
const toDays = (date: Date) => toJulian(date) - J2000;

const rightAscension = (l: number, b: number) =>
  Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const declination = (l: number, b: number) =>
  Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const azimuthOf = (H: number, phi: number, dec: number) =>
  Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitudeOf = (H: number, phi: number, dec: number) =>
  Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
const siderealTime = (d: number, lw: number) => rad * (280.16 + 360.9856235 * d) - lw;

const solarMeanAnomaly = (d: number) => rad * (357.5291 + 0.98560028 * d);
function eclipticLongitude(M: number) {
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const P = rad * 102.9372; // perihelion of the Earth
  return M + C + P + PI;
}
function sunCoords(d: number) {
  const M = solarMeanAnomaly(d);
  const L = eclipticLongitude(M);
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

export interface Position {
  /** Degrees above the horizon (negative below). */
  altitude: number;
  /** Degrees clockwise from true north. */
  azimuth: number;
}

function toCompass(azFromSouth: number): number {
  return ((azFromSouth / rad + 180) % 360 + 360) % 360;
}

export function sunPosition(date: Date, lat: number, lon: number): Position {
  const lw = rad * -lon;
  const phi = rad * lat;
  const d = toDays(date);
  const c = sunCoords(d);
  const H = siderealTime(d, lw) - c.ra;
  return { altitude: altitudeOf(H, phi, c.dec) / rad, azimuth: toCompass(azimuthOf(H, phi, c.dec)) };
}

/** Where a fixed point of the sky (J2000: hours, degrees) stands. */
export function equatorialPosition(date: Date, lat: number, lon: number, raHours: number, decDeg: number): Position {
  const phi = rad * lat;
  const dec = rad * decDeg;
  const H = siderealTime(toDays(date), rad * -lon) - rad * raHours * 15;
  return { altitude: altitudeOf(H, phi, dec) / rad, azimuth: toCompass(azimuthOf(H, phi, dec)) };
}

// --- rise / set -----------------------------------------------------------

const J0 = 0.0009;
const julianCycle = (d: number, lw: number) => Math.round(d - J0 - lw / (2 * PI));
const approxTransit = (Ht: number, lw: number, n: number) => J0 + (Ht + lw) / (2 * PI) + n;
const solarTransitJ = (ds: number, M: number, L: number) =>
  J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
const hourAngle = (h: number, phi: number, d: number) =>
  Math.acos((Math.sin(h) - Math.sin(phi) * Math.sin(d)) / (Math.cos(phi) * Math.cos(d)));

export interface SolarEvents {
  solarNoon: Date;
  nadir: Date;
  /** Altitude of the sun at solar noon, degrees. */
  noonAltitude: number;
  /** Altitude of the sun at nadir, degrees. */
  nadirAltitude: number;
  sunrise: Date | null;
  sunset: Date | null;
  civilDawn: Date | null;
  civilDusk: Date | null;
  nauticalDawn: Date | null;
  nauticalDusk: Date | null;
  astronomicalDawn: Date | null;
  astronomicalDusk: Date | null;
  goldenHourEnd: Date | null;
  goldenHourStart: Date | null;
  /** 'normal', or the sun stays up / down the whole day. */
  kind: 'normal' | 'polar-day' | 'polar-night';
}

/**
 * Sun events for the solar day whose transit is nearest `date`.
 * Pass local noon of the day you care about.
 */
export function solarEvents(date: Date, lat: number, lon: number): SolarEvents {
  const lw = rad * -lon;
  const phi = rad * lat;
  const d = toDays(date);
  const n = julianCycle(d, lw);
  const ds = approxTransit(0, lw, n);
  const M = solarMeanAnomaly(ds);
  const L = eclipticLongitude(M);
  const dec = declination(L, 0);
  const Jnoon = solarTransitJ(ds, M, L);

  const event = (angleDeg: number): [Date | null, Date | null] => {
    const w = hourAngle(angleDeg * rad, phi, dec);
    if (Number.isNaN(w)) return [null, null];
    const a = approxTransit(w, lw, n);
    const Jset = solarTransitJ(a, M, L);
    const Jrise = Jnoon - (Jset - Jnoon);
    return [fromJulian(Jrise), fromJulian(Jset)];
  };

  const [sunrise, sunset] = event(-0.833);
  const [civilDawn, civilDusk] = event(-6);
  const [nauticalDawn, nauticalDusk] = event(-12);
  const [astronomicalDawn, astronomicalDusk] = event(-18);
  const [goldenHourEnd, goldenHourStart] = event(6);

  const solarNoon = fromJulian(Jnoon);
  const nadir = fromJulian(Jnoon - 0.5);
  const noonAltitude = sunPosition(solarNoon, lat, lon).altitude;
  const nadirAltitude = sunPosition(nadir, lat, lon).altitude;
  const kind = sunrise ? 'normal' : noonAltitude > 0 ? 'polar-day' : 'polar-night';

  return {
    solarNoon,
    nadir,
    noonAltitude,
    nadirAltitude,
    sunrise,
    sunset,
    civilDawn,
    civilDusk,
    nauticalDawn,
    nauticalDusk,
    astronomicalDawn,
    astronomicalDusk,
    goldenHourEnd,
    goldenHourStart,
    kind,
  };
}

// --- moon -----------------------------------------------------------------

function moonCoords(d: number) {
  const L = rad * (218.316 + 13.176396 * d);
  const M = rad * (134.963 + 13.064993 * d);
  const F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M);
  const b = rad * 5.128 * Math.sin(F);
  const dt = 385001 - 20905 * Math.cos(M);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: dt };
}

export interface MoonState extends Position {
  /** Illuminated fraction 0..1. */
  illumination: number;
  /** 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  phase: number;
  phaseName: string;
}

export function moonState(date: Date, lat: number, lon: number): MoonState {
  const lw = rad * -lon;
  const phi = rad * lat;
  const d = toDays(date);
  const c = moonCoords(d);
  const H = siderealTime(d, lw) - c.ra;
  let h = altitudeOf(H, phi, c.dec);
  // Altitude refraction correction near the horizon.
  const hc = h < 0 ? 0 : h;
  h += 0.0002967 / Math.tan(hc + 0.00312536 / (hc + 0.08901179));

  const s = sunCoords(d);
  const sdist = 149_598_000;
  const ph = Math.acos(Math.sin(s.dec) * Math.sin(c.dec) + Math.cos(s.dec) * Math.cos(c.dec) * Math.cos(s.ra - c.ra));
  const inc = Math.atan2(sdist * Math.sin(ph), c.dist - sdist * Math.cos(ph));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - c.ra),
    Math.sin(s.dec) * Math.cos(c.dec) - Math.cos(s.dec) * Math.sin(c.dec) * Math.cos(s.ra - c.ra),
  );
  const illumination = (1 + Math.cos(inc)) / 2;
  const phase = 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / PI;

  return {
    altitude: h / rad,
    azimuth: toCompass(azimuthOf(H, phi, c.dec)),
    illumination,
    phase,
    phaseName: moonPhaseName(phase),
  };
}

function moonPhaseName(p: number): string {
  if (p < 0.03 || p > 0.97) return 'New moon';
  if (p < 0.22) return 'Waxing crescent';
  if (p < 0.28) return 'First quarter';
  if (p < 0.47) return 'Waxing gibbous';
  if (p < 0.53) return 'Full moon';
  if (p < 0.72) return 'Waning gibbous';
  if (p < 0.78) return 'Last quarter';
  return 'Waning crescent';
}
