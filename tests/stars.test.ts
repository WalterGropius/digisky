import { describe, expect, it } from 'vitest';
import { computeSky, equatorialPosition, starsInView, WEATHER_PRESETS, type WeatherPresetId } from '../src/engine/index.js';

const PRAGUE = { lat: 50.0755, lon: 14.4378, timeZone: 'Europe/Prague' };
const stars = (iso: string, weather: WeatherPresetId = 'clear') => {
  const s = computeSky({ ...PRAGUE, date: new Date(iso), weather: WEATHER_PRESETS[weather].sample });
  return starsInView(s.date, s.lat, s.lon, s.sun.altitude, s.palette);
};

describe('stars', () => {
  it('keeps Polaris at the height of the latitude', () => {
    for (const h of [0, 6, 12, 18]) {
      const p = equatorialPosition(new Date(Date.UTC(2026, 0, 10, h)), PRAGUE.lat, PRAGUE.lon, 2.53, 89.26);
      expect(Math.abs(p.altitude - PRAGUE.lat)).toBeLessThan(0.8);
    }
  });
  it('culminates Sirius due south, around midnight at New Year', () => {
    const at = (m: number) => equatorialPosition(new Date(Date.UTC(2026, 0, 1, 20, m)), PRAGUE.lat, PRAGUE.lon, 6.752, -16.72);
    let best = 0;
    for (let m = 0; m < 480; m++) if (at(m).altitude > at(best).altitude) best = m;
    expect(at(best).altitude).toBeCloseTo(90 - PRAGUE.lat - 16.72, 1);
    expect(Math.abs(at(best).azimuth - 180)).toBeLessThan(0.5);
    expect(Math.abs(best - 184)).toBeLessThan(15); // 23:04 UTC
  });
  it('shows Orion on a clear winter night and nothing by day or under cloud', () => {
    const names = stars('2026-01-15T21:30:00Z').map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['Betelgeuse', 'Rigel', 'Alnilam', 'Sirius']));
    expect(names).not.toContain('Acrux');
    expect(stars('2026-01-15T11:00:00Z')).toEqual([]);
    expect(stars('2026-01-15T21:30:00Z', 'overcast')).toEqual([]);
  });
  it('lets the brightest come out first', () => {
    const early = stars('2026-01-15T16:15:00Z').length;
    expect(early).toBeLessThan(stars('2026-01-15T17:30:00Z').length);
  });
});
