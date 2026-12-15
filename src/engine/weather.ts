// Weather input. Live data comes from Open-Meteo (free, no key, CORS-enabled),
// and a handful of presets let you preview any condition.

export interface WeatherSample {
  /** Total cloud cover, % */
  cloudCover: number;
  cloudLow?: number;
  cloudMid?: number;
  cloudHigh?: number;
  /** mm/h */
  precipitation: number;
  /** cm/h */
  snowfall?: number;
  /** WMO weather interpretation code */
  weatherCode: number;
  /** metres */
  visibility?: number;
  /** % */
  humidity?: number;
  /** km/h */
  windSpeed?: number;
  /** °C */
  temperature?: number;
}

export interface WeatherData {
  current: WeatherSample & { time: number };
  hourly: { time: number[]; samples: WeatherSample[] };
  timezone?: string;
  fetchedAt: number;
}

export type WeatherPresetId = 'clear' | 'cirrus' | 'partly' | 'overcast' | 'rain' | 'storm' | 'fog' | 'snow';

export const WEATHER_PRESETS: Record<WeatherPresetId, { label: string; sample: WeatherSample }> = {
  clear: { label: 'Clear', sample: { cloudCover: 0, cloudLow: 0, cloudMid: 0, cloudHigh: 0, precipitation: 0, weatherCode: 0, visibility: 40000, humidity: 50, windSpeed: 8 } },
  cirrus: { label: 'High cloud', sample: { cloudCover: 55, cloudLow: 0, cloudMid: 10, cloudHigh: 60, precipitation: 0, weatherCode: 1, visibility: 35000, humidity: 55, windSpeed: 12 } },
  partly: { label: 'Partly cloudy', sample: { cloudCover: 50, cloudLow: 35, cloudMid: 25, cloudHigh: 20, precipitation: 0, weatherCode: 2, visibility: 30000, humidity: 62, windSpeed: 14 } },
  overcast: { label: 'Overcast', sample: { cloudCover: 100, cloudLow: 96, cloudMid: 80, cloudHigh: 40, precipitation: 0, weatherCode: 3, visibility: 16000, humidity: 84, windSpeed: 12 } },
  rain: { label: 'Rain', sample: { cloudCover: 100, cloudLow: 100, cloudMid: 95, cloudHigh: 60, precipitation: 2.6, weatherCode: 63, visibility: 6000, humidity: 95, windSpeed: 20 } },
  storm: { label: 'Storm', sample: { cloudCover: 100, cloudLow: 100, cloudMid: 100, cloudHigh: 90, precipitation: 9, weatherCode: 95, visibility: 3000, humidity: 96, windSpeed: 38 } },
  fog: { label: 'Fog', sample: { cloudCover: 100, cloudLow: 100, cloudMid: 20, cloudHigh: 0, precipitation: 0, weatherCode: 45, visibility: 250, humidity: 100, windSpeed: 3 } },
  snow: { label: 'Snow', sample: { cloudCover: 100, cloudLow: 100, cloudMid: 90, cloudHigh: 50, precipitation: 1.1, snowfall: 1.2, weatherCode: 73, visibility: 2200, humidity: 93, windSpeed: 10 } },
};

export function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45) return 'Fog';
  if (code === 48) return 'Rime fog';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code === 61) return 'Light rain';
  if (code === 63) return 'Rain';
  if (code === 65) return 'Heavy rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code === 71) return 'Light snow';
  if (code === 73) return 'Snow';
  if (code === 75) return 'Heavy snow';
  if (code === 77) return 'Snow grains';
  if (code === 80) return 'Light showers';
  if (code === 81) return 'Showers';
  if (code === 82) return 'Heavy showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm, hail';
  return 'Unknown';
}

const isSnowCode = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86;
const isFogCode = (c: number) => c === 45 || c === 48;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Normalised factors the sky model consumes. All 0..1. */
export interface SkyWeather {
  /** Fraction of the sky with cloud texture. */
  cover: number;
  /** How completely the blue is hidden (low/mid cloud weighs most). */
  overcast: number;
  /** Optical thickness of the clouds that are there. */
  opacity: number;
  /** Share of cloud that is high, thin cirrus — catches sunset colour. */
  high: number;
  rain: number;
  snow: number;
  storm: number;
  fog: number;
  /** Humidity haze near the horizon. */
  haze: number;
  /** Cloud drift, 0 calm … 1 gale. */
  wind: number;
}

export function skyWeather(s: WeatherSample | null | undefined): SkyWeather {
  if (!s) return skyWeather(WEATHER_PRESETS.clear.sample);
  const total = clamp01(s.cloudCover / 100);
  const hasLayers = s.cloudLow != null && s.cloudMid != null && s.cloudHigh != null;
  const low = clamp01((s.cloudLow ?? 0) / 100);
  const mid = clamp01((s.cloudMid ?? 0) / 100);
  const high = clamp01((s.cloudHigh ?? 0) / 100);
  const overcast = hasLayers ? 1 - (1 - low) * (1 - 0.85 * mid) * (1 - 0.25 * high) : total * 0.92;
  const layerSum = low + mid + high;
  const opacity = layerSum > 0.01 ? (low * 1 + mid * 0.85 + high * 0.4) / layerSum : 0.85;
  const highShare = layerSum > 0.01 ? high / layerSum : 0;

  const code = s.weatherCode;
  const snowy = isSnowCode(code) || (s.snowfall ?? 0) > 0.05;
  const precip = Math.max(0, s.precipitation);
  const rain = snowy ? 0 : clamp01(precip / 4) ** 0.7 + (code >= 51 && code <= 67 ? 0.15 : 0);
  const snow = snowy ? clamp01(Math.max((s.snowfall ?? 0) / 1.5, precip / 2.5, 0.35)) : 0;
  const storm = code >= 95 ? 1 : 0;

  let fog = isFogCode(code) ? 0.85 : 0;
  if (s.visibility != null) fog = Math.max(fog, clamp01((8000 - s.visibility) / 7600) ** 1.4);

  const haze = clamp01(((s.humidity ?? 55) - 55) / 45) * 0.45 + 0.12;
  const wind = clamp01((s.windSpeed ?? 10) / 45);

  return {
    cover: Math.max(total, overcast),
    overcast: clamp01(overcast),
    opacity,
    high: highShare,
    rain: clamp01(rain),
    snow,
    storm,
    fog,
    haze,
    wind,
  };
}

// --- fetching ------------------------------------------------------------

const HOURLY = [
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'weather_code',
  'precipitation',
  'snowfall',
  'visibility',
  'relative_humidity_2m',
  'wind_speed_10m',
  'temperature_2m',
] as const;

const round2 = (x: number) => Math.round(x * 100) / 100;

export function openMeteoUrl(lat: number, lon: number, currentOnly = false): string {
  // Coordinates are rounded to ~1 km before they leave the device.
  const q = new URLSearchParams({
    latitude: String(round2(lat)),
    longitude: String(round2(lon)),
    current: HOURLY.join(','),
    timezone: 'auto',
    timeformat: 'unixtime',
  });
  if (!currentOnly) {
    q.set('hourly', HOURLY.join(','));
    q.set('past_days', '1');
    q.set('forecast_days', '2');
  }
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

type Row = Partial<Record<(typeof HOURLY)[number], number | null>>;

function toSample(r: Row): WeatherSample {
  const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    cloudCover: n(r.cloud_cover) ?? 0,
    cloudLow: n(r.cloud_cover_low),
    cloudMid: n(r.cloud_cover_mid),
    cloudHigh: n(r.cloud_cover_high),
    precipitation: n(r.precipitation) ?? 0,
    snowfall: n(r.snowfall),
    weatherCode: n(r.weather_code) ?? 0,
    visibility: n(r.visibility),
    humidity: n(r.relative_humidity_2m),
    windSpeed: n(r.wind_speed_10m),
    temperature: n(r.temperature_2m),
  };
}

export function parseOpenMeteo(json: unknown): WeatherData {
  const j = json as {
    current?: Row & { time: number };
    hourly?: Record<string, (number | null)[]> & { time: number[] };
    timezone?: string;
    error?: boolean;
    reason?: string;
  };
  if (!j || j.error || !j.current) throw new Error(j?.reason || 'Unexpected weather response');
  const times = (j.hourly?.time ?? []).map((t) => t * 1000);
  const samples = times.map((_, i) => {
    const row: Row = {};
    for (const k of HOURLY) row[k] = j.hourly?.[k]?.[i] ?? null;
    return toSample(row);
  });
  return {
    current: { ...toSample(j.current), time: j.current.time * 1000 },
    hourly: { time: times, samples },
    timezone: j.timezone,
    fetchedAt: Date.now(),
  };
}

export async function fetchWeather(lat: number, lon: number, signal?: AbortSignal, currentOnly = false): Promise<WeatherData> {
  const res = await fetch(openMeteoUrl(lat, lon, currentOnly), { signal });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json as { reason?: string } | null)?.reason || `Weather HTTP ${res.status}`);
  return parseOpenMeteo(json);
}

/** Weather at an instant: live conditions near "now", interpolated forecast otherwise. */
export function sampleWeather(data: WeatherData | null | undefined, at: Date): WeatherSample | null {
  if (!data) return null;
  const t = at.getTime();
  if (Math.abs(t - data.current.time) < 40 * 60000) return data.current;
  const { time, samples } = data.hourly;
  if (!time.length) return data.current;
  if (t <= time[0]) return samples[0];
  if (t >= time[time.length - 1]) return samples[samples.length - 1];
  let i = 1;
  while (i < time.length && time[i] < t) i++;
  const a = samples[i - 1];
  const b = samples[i];
  const u = (t - time[i - 1]) / (time[i] - time[i - 1]);
  const lerp = (x?: number, y?: number) => (x == null || y == null ? (x ?? y) : x + (y - x) * u);
  return {
    cloudCover: lerp(a.cloudCover, b.cloudCover) ?? 0,
    cloudLow: lerp(a.cloudLow, b.cloudLow),
    cloudMid: lerp(a.cloudMid, b.cloudMid),
    cloudHigh: lerp(a.cloudHigh, b.cloudHigh),
    precipitation: lerp(a.precipitation, b.precipitation) ?? 0,
    snowfall: lerp(a.snowfall, b.snowfall),
    weatherCode: u < 0.5 ? a.weatherCode : b.weatherCode,
    visibility: lerp(a.visibility, b.visibility),
    humidity: lerp(a.humidity, b.humidity),
    windSpeed: lerp(a.windSpeed, b.windSpeed),
    temperature: lerp(a.temperature, b.temperature),
  };
}
