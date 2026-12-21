// The sky as a stylesheet (or JSON) for any website:
//   <link rel="stylesheet" href="https://…/theme.css">
// Location: ?lat=&lon= (and optionally &tz=), else the visitor's IP.
// Options: &circadian=off, &bedtime=21:00, &latest=22:00, &vibrance=0.9,
//          &t=<ISO time>, &apply=1 (also styles <html>).

import {
  computeSky,
  DEFAULT_OPTIONS,
  fetchWeather,
  formatClock,
  guessTimeZone,
  isValidTimeZone,
  themeOf,
  type SkyOptions,
  type WeatherSample,
} from '../src/engine/index.js';
import { locationFromHeaders } from './geo.js';

const num = (v: string | null) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const hhmm = (v: string | null, fallback: string) => (v && /^\d{1,2}:\d{2}$/.test(v) ? v : fallback);

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const q = url.searchParams;
  const format = q.get('format') === 'json' || url.pathname.endsWith('.json') ? 'json' : 'css';

  let lat = num(q.get('lat'));
  let lon = num(q.get('lon'));
  let timeZone = q.get('tz');
  let source = 'query';
  let city: string | undefined;
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    const ip = locationFromHeaders(request.headers);
    if (ip) {
      ({ lat, lon } = ip);
      timeZone = timeZone || ip.timezone || null;
      city = ip.city;
      source = 'ip';
    } else {
      lat = 50.08;
      lon = 14.42;
      timeZone = timeZone || 'Europe/Prague';
      city = 'Prague';
      source = 'default';
    }
  }

  const t = q.get('t');
  const date = t && !Number.isNaN(Date.parse(t)) ? new Date(t) : new Date();

  let weather: WeatherSample | null = null;
  try {
    const wx = await fetchWeather(lat!, lon!, AbortSignal.timeout(2500), true);
    weather = wx.current;
    if (!isValidTimeZone(timeZone)) timeZone = wx.timezone ?? null;
  } catch {
    // Clear sky it is.
  }
  if (!isValidTimeZone(timeZone)) timeZone = guessTimeZone(lon!);

  const options: SkyOptions = {
    circadian: q.get('circadian') !== 'off',
    bedtime: hhmm(q.get('bedtime'), DEFAULT_OPTIONS.bedtime),
    latestBedtime: hhmm(q.get('latest'), DEFAULT_OPTIONS.latestBedtime),
    vibrance: Math.min(1.6, Math.max(0, num(q.get('vibrance')) ?? DEFAULT_OPTIONS.vibrance)),
  };

  const state = computeSky({ date, lat: lat!, lon: lon!, timeZone, weather, options });
  const theme = themeOf(state);
  const headers: Record<string, string> = {
    'access-control-allow-origin': '*',
    // Per-visitor answers must not be shared through the CDN, nor may the
    // fallback city: other visitors ask for the same URL.
    'cache-control': source !== 'query' ? 'private, max-age=300' : 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
  };

  if (format === 'json') {
    const s = state.context.schedule;
    const iso = (d: Date | null) => (d ? d.toISOString() : null);
    return Response.json(
      {
        location: { lat, lon, timeZone, source, city },
        time: date.toISOString(),
        localTime: formatClock(date, timeZone),
        phase: state.phase,
        sun: state.sun,
        moon: state.moon,
        weather: { label: state.weather.label, sample: weather },
        lamp: {
          ...state.lamp,
          schedule: {
            nauticalDawn: iso(s.nauticalDawn),
            sunrise: iso(s.sunrise),
            solarNoon: iso(s.solarNoon),
            sunset: iso(s.sunset),
            windDown: iso(s.windDown),
            nightMode: iso(s.nightMode),
            dim: iso(s.dim),
            sleep: iso(s.sleep),
          },
        },
        scheme: theme.scheme,
        colors: theme.colors,
        vars: theme.vars,
      },
      { headers },
    );
  }

  const lines = Object.entries(theme.vars).map(([k, v]) => `  ${k}: ${v};`);
  const where = city ? `${city} (${source})` : `${lat!.toFixed(2)}, ${lon!.toFixed(2)} (${source})`;
  let css = `/* digisky · ${where} · ${formatClock(date, timeZone)} ${timeZone} · ${state.phase.label} · ${state.weather.label} */\n`;
  css += `:root {\n  color-scheme: ${theme.scheme};\n${lines.join('\n')}\n  --sky-phase: "${state.phase.id}";\n}\n`;
  if (q.get('apply') === '1') {
    css += `html {\n  min-height: 100%;\n  background: var(--sky-gradient), var(--sky-bg);\n  background-attachment: fixed;\n  color: var(--sky-ink);\n}\n`;
  }
  return new Response(css, { headers: { ...headers, 'content-type': 'text/css; charset=utf-8' } });
}
