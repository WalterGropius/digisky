// Where is the viewer? In order of preference:
//  1. a place they picked,
//  2. the browser's precise location (only once they opt in),
//  3. the IP address, resolved at the edge by /api/geo,
//  4. the browser's time zone, mapped to its namesake city.
// Coordinates sent to third-party services are rounded to ~1 km.

import { guessTimeZone } from '../engine/time';

export type PlaceSource = 'manual' | 'precise' | 'ip' | 'timezone';

export interface Place {
  lat: number;
  lon: number;
  name?: string;
  country?: string;
  timeZone: string;
  source: PlaceSource;
  /** The zone is an estimate; the weather service will name the real one. */
  zoneGuessed?: boolean;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Coordinates from text (URL, data attributes), or null if they are not on Earth. */
export function parsePlace(lat: string, lon: string): { lat: number; lon: number } | null {
  const p = { lat: Number(lat), lon: Number(lon) };
  return Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? p : null;
}

export const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

// prettier-ignore
const ZONES: Record<string, [number, number]> = {
  'Europe/Prague': [50.08, 14.42], 'Europe/Bratislava': [48.15, 17.11], 'Europe/Vienna': [48.21, 16.37],
  'Europe/Berlin': [52.52, 13.4], 'Europe/Warsaw': [52.23, 21.01], 'Europe/Budapest': [47.5, 19.04],
  'Europe/London': [51.51, -0.13], 'Europe/Dublin': [53.35, -6.26], 'Europe/Paris': [48.86, 2.35],
  'Europe/Madrid': [40.42, -3.7], 'Europe/Lisbon': [38.72, -9.14], 'Europe/Rome': [41.9, 12.5],
  'Europe/Amsterdam': [52.37, 4.9], 'Europe/Brussels': [50.85, 4.35], 'Europe/Zurich': [47.38, 8.54],
  'Europe/Copenhagen': [55.68, 12.57], 'Europe/Stockholm': [59.33, 18.07], 'Europe/Oslo': [59.91, 10.75],
  'Europe/Helsinki': [60.17, 24.94], 'Europe/Tallinn': [59.44, 24.75], 'Europe/Riga': [56.95, 24.11],
  'Europe/Vilnius': [54.69, 25.28], 'Europe/Kyiv': [50.45, 30.52], 'Europe/Kiev': [50.45, 30.52],
  'Europe/Bucharest': [44.43, 26.1], 'Europe/Sofia': [42.7, 23.32], 'Europe/Athens': [37.98, 23.73],
  'Europe/Istanbul': [41.01, 28.98], 'Europe/Moscow': [55.76, 37.62], 'Europe/Belgrade': [44.79, 20.45],
  'Europe/Zagreb': [45.81, 15.98], 'Europe/Ljubljana': [46.06, 14.51], 'Atlantic/Reykjavik': [64.15, -21.94],
  'America/New_York': [40.71, -74.01], 'America/Toronto': [43.65, -79.38], 'America/Chicago': [41.88, -87.63],
  'America/Denver': [39.74, -104.99], 'America/Phoenix': [33.45, -112.07], 'America/Los_Angeles': [34.05, -118.24],
  'America/Vancouver': [49.28, -123.12], 'America/Anchorage': [61.22, -149.9], 'Pacific/Honolulu': [21.31, -157.86],
  'America/Mexico_City': [19.43, -99.13], 'America/Bogota': [4.71, -74.07], 'America/Lima': [-12.05, -77.04],
  'America/Santiago': [-33.45, -70.67], 'America/Sao_Paulo': [-23.55, -46.63], 'America/Argentina/Buenos_Aires': [-34.6, -58.38],
  'America/Halifax': [44.65, -63.58], 'America/Montreal': [45.5, -73.57],
  'Africa/Cairo': [30.04, 31.24], 'Africa/Lagos': [6.52, 3.38], 'Africa/Nairobi': [-1.29, 36.82],
  'Africa/Johannesburg': [-26.2, 28.05], 'Africa/Casablanca': [33.57, -7.59],
  'Asia/Dubai': [25.2, 55.27], 'Asia/Jerusalem': [31.77, 35.21], 'Asia/Tehran': [35.69, 51.39],
  'Asia/Kolkata': [28.61, 77.21], 'Asia/Calcutta': [28.61, 77.21], 'Asia/Bangkok': [13.76, 100.5],
  'Asia/Singapore': [1.35, 103.82], 'Asia/Jakarta': [-6.21, 106.85], 'Asia/Hong_Kong': [22.32, 114.17],
  'Asia/Shanghai': [31.23, 121.47], 'Asia/Taipei': [25.03, 121.57], 'Asia/Seoul': [37.57, 126.98],
  'Asia/Tokyo': [35.68, 139.69], 'Asia/Manila': [14.6, 120.98], 'Asia/Karachi': [24.86, 67.0],
  'Australia/Sydney': [-33.87, 151.21], 'Australia/Melbourne': [-37.81, 144.96], 'Australia/Brisbane': [-27.47, 153.03],
  'Australia/Perth': [-31.95, 115.86], 'Australia/Adelaide': [-34.93, 138.6], 'Pacific/Auckland': [-36.85, 174.76],
};

export function timeZonePlace(timeZone = browserTimeZone()): Place {
  const known = ZONES[timeZone];
  const city = timeZone.split('/').pop()?.replace(/_/g, ' ');
  if (known) return { lat: known[0], lon: known[1], name: city, timeZone, source: 'timezone' };
  // Unknown zone: longitude from the UTC offset, a plausible latitude by region.
  const offset = -new Date().getTimezoneOffset();
  const south = /^(Australia|Antarctica)\//.test(timeZone) || /Auckland|Santiago|Johannesburg|Buenos|Montevideo|Sao_Paulo/.test(timeZone);
  return { lat: south ? -30 : 45, lon: Math.max(-180, Math.min(180, (offset / 60) * 15)), name: city, timeZone, source: 'timezone' };
}

export async function ipPlace(signal?: AbortSignal): Promise<Place | null> {
  try {
    const res = await fetch('/api/geo', { signal });
    if (!res.ok) return null;
    const j = (await res.json()) as { lat?: number; lon?: number; city?: string; country?: string; timezone?: string };
    if (typeof j.lat !== 'number' || typeof j.lon !== 'number') return null;
    return { lat: j.lat, lon: j.lon, name: j.city, country: j.country, timeZone: j.timezone || browserTimeZone(), source: 'ip' };
  } catch {
    return null;
  }
}

export function precisePlace(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Geolocation is not available'));
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, timeZone: guessTimeZone(pos.coords.longitude, browserTimeZone()), source: 'precise' }),
      (err) => reject(new Error(err.message || 'Location denied')),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 30 * 60 * 1000 },
    );
  });
}

export async function reverseGeocode(lat: number, lon: number): Promise<{ name?: string; country?: string }> {
  try {
    const q = new URLSearchParams({ latitude: String(round2(lat)), longitude: String(round2(lon)), localityLanguage: 'en' });
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?${q}`);
    if (!res.ok) return {};
    const j = (await res.json()) as { city?: string; locality?: string; principalSubdivision?: string; countryCode?: string };
    return { name: j.city || j.locality || j.principalSubdivision || undefined, country: j.countryCode || undefined };
  } catch {
    return {};
  }
}

export interface SearchResult {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  country?: string;
  timeZone?: string;
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const q = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' });
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`, { signal });
  if (!res.ok) return [];
  const j = (await res.json()) as {
    results?: { name: string; latitude: number; longitude: number; country_code?: string; country?: string; admin1?: string; timezone?: string }[];
  };
  return (j.results ?? []).map((r) => ({
    name: r.name,
    detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
    country: r.country_code,
    timeZone: r.timezone,
  }));
}

const KEY_PLACE = 'digisky:place';
const KEY_PRECISE = 'digisky:precise';

export function savedPlace(): Place | null {
  try {
    const raw = localStorage.getItem(KEY_PLACE);
    return raw ? (JSON.parse(raw) as Place) : null;
  } catch {
    return null;
  }
}

export function savePlace(place: Place | null) {
  try {
    if (place) localStorage.setItem(KEY_PLACE, JSON.stringify(place));
    else localStorage.removeItem(KEY_PLACE);
  } catch {
    /* private mode */
  }
}

export function preciseOptIn(): boolean {
  try {
    return localStorage.getItem(KEY_PRECISE) === '1';
  } catch {
    return false;
  }
}

export function setPreciseOptIn(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY_PRECISE, '1');
    else localStorage.removeItem(KEY_PRECISE);
  } catch {
    /* private mode */
  }
}
