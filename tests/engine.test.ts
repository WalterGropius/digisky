import { describe, expect, it } from 'vitest';
import {
  computeSky,
  contrast,
  dayContext,
  DEFAULT_OPTIONS,
  formatClock,
  hex,
  labToRgb,
  lampLevels,
  lampSchedule,
  localDay,
  solarEvents,
  themeOf,
  toHex,
  WEATHER_PRESETS,
  zonedTimeToUtc,
  type SolarEvents,
  type WeatherPresetId,
} from '../src/engine/index.js';

const PRAGUE = { lat: 50.0755, lon: 14.4378, timeZone: 'Europe/Prague' };
const at = (y: number, m: number, d: number, h: number, min = 0, tz = PRAGUE.timeZone) => zonedTimeToUtc(y, m, d, h, min, tz);
const minutesOfDay = (d: Date | null, tz = PRAGUE.timeZone) => {
  const [h, m] = formatClock(d, tz).split(':').map(Number);
  return h * 60 + m;
};

describe('time zones', () => {
  it('maps wall clock to instants across DST', () => {
    expect(at(2026, 1, 15, 12).toISOString()).toBe('2026-01-15T11:00:00.000Z');
    expect(at(2026, 7, 15, 12).toISOString()).toBe('2026-07-15T10:00:00.000Z');
    const day = localDay(at(2026, 3, 29, 12), PRAGUE.timeZone); // spring-forward day, 23 h long
    expect((day.end.getTime() - day.start.getTime()) / 3_600_000).toBe(23);
  });
});

describe('sun', () => {
  // Reference: timeanddate.com / meteogram.cz for Prague.
  it('matches Prague at the summer solstice', () => {
    const e = solarEvents(at(2026, 6, 21, 12), PRAGUE.lat, PRAGUE.lon);
    expect(Math.abs(minutesOfDay(e.sunrise) - (4 * 60 + 52))).toBeLessThanOrEqual(3);
    expect(Math.abs(minutesOfDay(e.sunset) - (21 * 60 + 15))).toBeLessThanOrEqual(3);
  });
  it('matches Prague in mid December', () => {
    const e = solarEvents(at(2026, 12, 15, 12), PRAGUE.lat, PRAGUE.lon);
    expect(Math.abs(minutesOfDay(e.sunrise) - (7 * 60 + 53))).toBeLessThanOrEqual(3);
    expect(Math.abs(minutesOfDay(e.sunset) - (16 * 60 + 1))).toBeLessThanOrEqual(3);
  });
  it('knows polar day and night', () => {
    expect(solarEvents(new Date('2026-06-21T12:00:00Z'), 78.2, 15.6).kind).toBe('polar-day');
    expect(solarEvents(new Date('2026-12-21T12:00:00Z'), 78.2, 15.6).kind).toBe('polar-night');
  });
});

// A fake day with a chosen sunset, to test the lamp rules in isolation.
function fakeEvents(sunsetH: number, sunsetM: number): SolarEvents {
  const d = (h: number, m: number) => at(2026, 6, 1, h, m);
  return {
    solarNoon: d(13, 0), nadir: d(1, 0), noonAltitude: 60, nadirAltitude: -15,
    sunrise: d(5, 0), sunset: d(sunsetH, sunsetM), civilDawn: d(4, 20), civilDusk: null,
    nauticalDawn: d(3, 30), nauticalDusk: null, astronomicalDawn: null, astronomicalDusk: null,
    goldenHourEnd: null, goldenHourStart: null, kind: 'normal',
  };
}
const day = localDay(at(2026, 6, 1, 12), PRAGUE.timeZone);
const schedule = (h: number, m: number) => lampSchedule(fakeEvents(h, m), day, PRAGUE.timeZone);
const clock = (d: Date) => formatClock(d, PRAGUE.timeZone);

describe('lamp schedule (rules A–H)', () => {
  it('latest Czech sunset 21:17 → sleep 22:00, 28 min night mode, 15 min transition', () => {
    const s = schedule(21, 17);
    expect(clock(s.sleep)).toBe('22:00');
    expect(s.nightModeMinutes).toBe(28);
    expect(s.transitionMinutes).toBe(15);
    expect(clock(s.windDown)).toBe('21:17');
  });
  it('winter sunset → sleep 21:00 with the full 90 min night mode', () => {
    const s = schedule(16, 0);
    expect(clock(s.sleep)).toBe('21:00');
    expect(s.nightModeMinutes).toBe(90);
    expect(clock(s.nightMode)).toBe('19:30');
    expect(s.transitionMinutes).toBe(210);
  });
  it('bedtime outranks night-mode length (priority 1 over 2)', () => {
    const s = schedule(20, 0);
    expect(clock(s.sleep)).toBe('21:00');
    expect(s.nightModeMinutes).toBe(45);
    expect(s.transitionMinutes).toBe(15);
  });
  it('h is a quarter of night mode before sleep and never more than 33 min', () => {
    for (const [h, m] of [[16, 0], [20, 0], [21, 17]] as const) {
      const s = schedule(h, m);
      const hold = (s.sleep.getTime() - s.dim.getTime()) / 60000;
      expect(hold).toBeCloseTo(Math.min(33, s.nightModeMinutes / 4), 5);
    }
  });
  it('sunset after the latest bedtime window starts the wind-down before sunset', () => {
    const s = schedule(21, 40);
    expect(clock(s.sleep)).toBe('22:00');
    expect(s.beforeSunset).toBe(true);
    expect(s.nightModeMinutes).toBe(28);
  });
  it('channels follow the described curve', () => {
    const s = schedule(16, 0);
    const lv = (h: number, m = 0) => lampLevels(at(2026, 6, 1, h, m), s);
    expect(lv(2).night).toBeCloseTo(0.33);            // before nautical dawn
    expect(lv(5).day).toBeCloseTo(0.5);               // sunrise: day 50 %
    expect(lv(5).night).toBeCloseTo(0);               //          night 0 %
    expect(lv(13).day).toBeCloseTo(1);                // noon: 100 %
    expect(lv(16).day).toBeCloseTo(0.5);              // sunset: back to 50 %
    expect(lv(19, 30).night).toBeCloseTo(0.7);        // night mode: 70 %
    expect(lv(19, 30).day).toBeCloseTo(0);
    expect(lv(20, 50).night).toBeCloseTo(0.33);       // after h: 33 %
    expect(lv(20, 50).warmth).toBe(1);
  });
});

describe('theme', () => {
  const presets = Object.keys(WEATHER_PRESETS) as WeatherPresetId[];
  const hours = Array.from({ length: 48 }, (_, i) => i / 2);
  it('reports the weakest text-on-sky contrast', () => {
    let worst = { c: 99, label: '' };
    for (const month of [3, 6, 12]) for (const preset of presets) for (const h of hours) {
      const date = at(2026, month, 15, Math.floor(h), (h % 1) * 60);
      const t = themeOf(computeSky({ ...PRAGUE, date, weather: WEATHER_PRESETS[preset].sample }));
      const c = contrast(hex(t.colors.ink), hex(t.colors.bg));
      if (c < worst.c) worst = { c, label: `${month}/${preset}/${h}` };
    }
    process.stdout.write(`\nweakest ink-on-sky: ${worst.c.toFixed(2)} at ${worst.label}\n`);
    expect(worst.c).toBeGreaterThan(3);
  });
  it('keeps text readable at every half hour, in every weather, both seasons', () => {
    for (const month of [6, 12]) {
      for (const preset of presets) {
        for (const h of hours) {
          const date = at(2026, month, 15, Math.floor(h), (h % 1) * 60);
          const s = computeSky({ ...PRAGUE, date, weather: WEATHER_PRESETS[preset].sample });
          const t = themeOf(s);
          const bg = hex(t.colors.bg);
          const ink = hex(t.colors.ink);
          const muted = hex(t.colors.inkMuted);
          const solid = hex(t.colors.surfaceSolid);
          const label = `${month}/${preset}/${h}`;
          // AAA on surfaces; at bedtime the 2000 K ceiling (no blue) caps amber text a little lower.
          const primary = s.lamp.warmth > 0.15 ? 6 : 6.9;
          expect(contrast(ink, solid), label).toBeGreaterThanOrEqual(primary);
          // Straight on the sky: a mid-grey twilight caps any colour at ~4.6:1.
          expect(contrast(ink, bg), label).toBeGreaterThanOrEqual(4.3);
          expect(contrast(muted, solid), label).toBeGreaterThanOrEqual(4.5);
          expect(contrast(muted, bg), label).toBeGreaterThanOrEqual(3.1);
          expect(contrast(hex(t.colors.accentInk), hex(t.colors.accent)), label).toBeGreaterThanOrEqual(4.4);
        }
      }
    }
  });
  it('is blue-free in night mode', () => {
    const date = at(2026, 12, 15, 20, 30);
    const s = computeSky({ ...PRAGUE, date, weather: WEATHER_PRESETS.clear.sample });
    expect(s.lamp.warmth).toBe(1);
    const t = themeOf(s);
    for (const [name, value] of Object.entries(t.colors)) {
      if (!value.startsWith('#')) continue;
      const [r, g, b] = labToRgb(hex(value));
      expect(b, name).toBeLessThanOrEqual(0.06);
      expect(g, name).toBeLessThanOrEqual(r * 0.62 + 0.01);
    }
  });
  it('shows true colours when the circadian filter is off', () => {
    const date = at(2026, 12, 15, 20, 30);
    const s = computeSky({ ...PRAGUE, date, options: { ...DEFAULT_OPTIONS, circadian: false } });
    const [r, , b] = labToRgb(s.palette.zenith);
    expect(b).toBeGreaterThan(r);
  });
  it('round-trips colours', () => {
    for (const c of ['#000000', '#ffffff', '#3871c2', '#ff890e']) expect(toHex(hex(c))).toBe(c);
  });
  it('caches day context', () => {
    const d = at(2026, 12, 15, 12);
    expect(dayContext(d, PRAGUE.lat, PRAGUE.lon, PRAGUE.timeZone, DEFAULT_OPTIONS)).toBe(
      dayContext(d, PRAGUE.lat, PRAGUE.lon, PRAGUE.timeZone, DEFAULT_OPTIONS),
    );
  });
});
