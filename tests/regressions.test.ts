import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../api/theme.js';
import {
  atLocalTime,
  computeSky,
  DEFAULT_OPTIONS,
  formatClock,
  formatDate,
  guessTimeZone,
  localDay,
  toLch,
  WEATHER_PRESETS,
  zonedTimeToUtc,
} from '../src/engine/index.js';

const PRAGUE = { lat: 50.0755, lon: 14.4378, timeZone: 'Europe/Prague' };
const HELSINKI = { lat: 60.17, lon: 24.94, timeZone: 'Europe/Helsinki' };

describe('days and zones', () => {
  it('starts the day after midnight where the clocks skip midnight', () => {
    // Chile, 6 September 2026: 00:00 does not exist, the day starts at 01:00.
    const day = localDay(new Date('2026-09-06T18:00:00Z'), 'America/Santiago');
    expect(formatClock(day.start, 'America/Santiago')).toBe('01:00');
    expect((day.end.getTime() - day.start.getTime()) / 3_600_000).toBe(23);
  });
  it('does not hand out yesterday when it reuses the last day', () => {
    const days = ['22:59', '23:00'].map((t) => localDay(new Date(`2026-01-15T${t}:00Z`), PRAGUE.timeZone).day);
    expect(days).toEqual([15, 16]);
    expect(formatDate(new Date('2026-01-15T12:00:00Z'), PRAGUE.timeZone)).toBe('Thursday 15 January');
    expect(formatDate(new Date('2026-01-15T12:00:00Z'), PRAGUE.timeZone, { weekday: 'short' })).toBe('Thu 15 January');
  });
  it('puts noon where noon is on a 23 h day', () => {
    const day = localDay(new Date('2026-03-29T12:00:00Z'), PRAGUE.timeZone);
    expect((atLocalTime(day, '12:00', PRAGUE.timeZone).getTime() - day.start.getTime()) / 3_600_000).toBe(11);
  });
  it('guesses a zone from the longitude only when the local one is implausible', () => {
    expect(guessTimeZone(14.4, 'Europe/Prague')).toBe('Europe/Prague');
    expect(guessTimeZone(139.7, 'America/New_York')).toBe('Etc/GMT-9');
    expect(guessTimeZone(-74)).toBe('Etc/GMT+5');
    expect(guessTimeZone(0)).toBe('UTC');
    expect(guessTimeZone(-179, 'Pacific/Auckland')).toBe('Pacific/Auckland');
  });
});

describe('evening', () => {
  it('lasts until the sun is at its lowest, not until midnight', () => {
    const at = (iso: string) => computeSky({ ...HELSINKI, date: new Date(iso) });
    const before = at('2026-08-01T20:59:00Z'); // 23:59
    const after = at('2026-08-01T21:01:00Z'); //  00:01, sun still sinking
    expect(after.sun.altitude).toBeLessThan(before.sun.altitude);
    expect(before.phase.label).toBe('Nautical dusk');
    expect(after.phase.label).toBe('Nautical dusk');
    // …and the colours no longer jump at midnight.
    expect(Math.abs(toLch(after.rawPalette.glow).h - toLch(before.rawPalette.glow).h)).toBeLessThan(3);
    expect(at('2026-08-01T23:30:00Z').phase.label).toBe('Nautical dawn');
  });
});

describe('bedtime past midnight', () => {
  const options = { ...DEFAULT_OPTIONS, bedtime: '00:30', latestBedtime: '01:00' };
  const sky = (d: number, h: number, m: number) =>
    computeSky({ ...PRAGUE, options, date: zonedTimeToUtc(2026, 12, d, h, m, PRAGUE.timeZone) });

  it('belongs to the evening before', () => {
    const { schedule } = sky(15, 12, 0).context;
    expect(formatClock(schedule.sleep, PRAGUE.timeZone)).toBe('00:30');
    expect(formatClock(schedule.nightMode, PRAGUE.timeZone)).toBe('23:00');
    expect(schedule.sleep > schedule.nightMode).toBe(true);
  });
  it('keeps the lamp on its curve across midnight', () => {
    expect(sky(16, 0, 1).lamp.stage).toBe('night-mode');
    expect(Math.abs(sky(16, 0, 1).lamp.night - sky(15, 23, 59).lamp.night)).toBeLessThan(0.05);
    expect(sky(16, 0, 31).lamp.stage).toBe('night');
  });
});

describe('/theme', () => {
  afterEach(() => vi.unstubAllGlobals());
  const get = (path: string, headers = {}) => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    return GET(new Request(`https://digisky.test${path}`, { headers }));
  };

  it('answers in CSS and JSON', async () => {
    const css = await get('/theme.css?lat=50.08&lon=14.42&tz=Europe/Prague&t=2026-06-15T10:00:00Z&apply=1');
    expect(css.headers.get('content-type')).toContain('text/css');
    const text = await css.text();
    expect(text).toContain('--sky-ink: #');
    expect(text).toContain('html {');
    const json = await (await get('/theme.json?lat=50.08&lon=14.42&tz=Europe/Prague&t=2026-06-15T10:00:00Z')).json();
    expect(json).toMatchObject({ localTime: '12:00', phase: { id: 'midday' }, scheme: 'light' });
  });
  it('lets the CDN share only answers that depend on the URL alone', async () => {
    const cache = async (path: string, headers = {}) => (await get(path, headers)).headers.get('cache-control');
    expect(await cache('/theme.css?lat=50&lon=14')).toContain('public');
    expect(await cache('/theme.css', { 'x-vercel-ip-latitude': '48.8', 'x-vercel-ip-longitude': '2.3' })).toContain('private');
    expect(await cache('/theme.css')).toContain('private');
  });
  it('keeps bedtime on the right side of the planet without a zone', async () => {
    const json = await (await get('/theme.json?lat=35.68&lon=139.69&t=2026-12-15T12:30:00Z')).json(); // 21:30 in Tokyo
    expect(json.lamp.stage).toBe('sleep');
  });
});

it('every preset gives finite tokens', () => {
  for (const { sample } of Object.values(WEATHER_PRESETS))
    expect(JSON.stringify(computeSky({ ...PRAGUE, date: new Date('2026-06-15T19:00:00Z'), weather: sample }).palette)).not.toContain('null');
});
