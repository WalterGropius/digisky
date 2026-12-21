// Public entry point of the sky engine. Pure TypeScript, no DOM: the same
// code runs in the browser app, the embeddable script and the server
// endpoints.

import { moonState, solarEvents, sunPosition, type MoonState, type Position, type SolarEvents } from './astro.js';
import { DEFAULT_CIRCADIAN, lampLevels, lampSchedule, type LampLevels, type LampSchedule } from './circadian.js';
import { skyPalette, type SkyPalette } from './sky.js';
import { averageSky, buildTheme, circadianFilter, filterPalette, type ColorFilter, type ThemeTokens } from './theme.js';
import { mix } from './color.js';
import { addMinutes, localDay, parseHHMM, type LocalDay } from './time.js';
import { skyWeather, weatherLabel, type SkyWeather, type WeatherSample } from './weather.js';

export * from './astro.js';
export * from './circadian.js';
export * from './color.js';
export * from './sky.js';
export * from './stars.js';
export * from './theme.js';
export * from './time.js';
export * from './weather.js';

export interface SkyOptions {
  /** Apply the evening ember filter (no blue, little green after sunset). */
  circadian: boolean;
  bedtime: string;
  latestBedtime: string;
  /** Chroma multiplier, ~0.4 (quiet) … 1.4 (vivid). */
  vibrance: number;
}

export const DEFAULT_OPTIONS: SkyOptions = {
  circadian: true,
  bedtime: DEFAULT_CIRCADIAN.bedtime,
  latestBedtime: DEFAULT_CIRCADIAN.latestBedtime,
  vibrance: 0.92,
};

export interface SkyInput {
  date: Date;
  lat: number;
  lon: number;
  timeZone: string;
  weather?: WeatherSample | null;
  options?: Partial<SkyOptions>;
}

export type PhaseId =
  | 'night'
  | 'astronomical-twilight'
  | 'nautical-twilight'
  | 'blue-hour'
  | 'sunrise'
  | 'sunset'
  | 'golden-hour'
  | 'morning'
  | 'midday'
  | 'afternoon';

export interface SkyPhase {
  id: PhaseId;
  label: string;
}

export interface DayContext {
  day: LocalDay;
  events: SolarEvents;
  schedule: LampSchedule;
}

export interface SkyState {
  date: Date;
  lat: number;
  lon: number;
  timeZone: string;
  options: SkyOptions;
  sun: Position;
  moon: MoonState;
  evening: boolean;
  phase: SkyPhase;
  context: DayContext;
  lamp: LampLevels;
  weather: { sample: WeatherSample | null; label: string; factors: SkyWeather };
  /** The world as it is. */
  rawPalette: SkyPalette;
  /** The world through the circadian filter: what gets rendered. */
  palette: SkyPalette;
  filter: ColorFilter;
  /** Same warmth, gentler dimming: small text emits little light. */
  textFilter: ColorFilter;
}

const dayCache = new Map<string, DayContext>();

export function dayContext(date: Date, lat: number, lon: number, timeZone: string, options: SkyOptions): DayContext {
  const day = localDay(date, timeZone);
  const key = `${day.key}|${lat.toFixed(3)}|${lon.toFixed(3)}|${options.bedtime}|${options.latestBedtime}`;
  const hit = dayCache.get(key);
  if (hit) return hit;
  const middle = new Date((day.start.getTime() + day.end.getTime()) / 2);
  const events = solarEvents(middle, lat, lon);
  const schedule = lampSchedule(events, day, timeZone, {
    bedtime: options.bedtime,
    latestBedtime: options.latestBedtime,
  });
  const ctx = { day, events, schedule };
  dayCache.set(key, ctx);
  if (dayCache.size > 48) dayCache.delete(dayCache.keys().next().value!);
  return ctx;
}

export function phaseOf(altitude: number, evening: boolean, events: SolarEvents, date: Date): SkyPhase {
  const dawnDusk = (morning: string, eveningLabel: string) => (evening ? eveningLabel : morning);
  if (altitude < -18) return { id: 'night', label: 'Night' };
  if (altitude < -12)
    return { id: 'astronomical-twilight', label: dawnDusk('First light', 'Last light') };
  if (altitude < -6) return { id: 'nautical-twilight', label: dawnDusk('Nautical dawn', 'Nautical dusk') };
  if (altitude < -1.5) return { id: 'blue-hour', label: 'Blue hour' };
  if (altitude < 1.5) return evening ? { id: 'sunset', label: 'Sunset' } : { id: 'sunrise', label: 'Sunrise' };
  if (altitude < 6) return { id: 'golden-hour', label: 'Golden hour' };
  const fromNoon = (date.getTime() - events.solarNoon.getTime()) / 3_600_000;
  if (Math.abs(fromNoon) < 1.5) return { id: 'midday', label: 'Midday' };
  return !evening ? { id: 'morning', label: 'Morning' } : { id: 'afternoon', label: 'Afternoon' };
}

/** Highest luminance a background may keep under the ember filter. */
const EMBER_CEILING = 0.032;

function nightDim(lamp: LampLevels): number {
  if (lamp.stage === 'wind-down') return 1;
  // At dawn the lamp brightens with the day channel.
  if (lamp.stage === 'dawn') return 0.55 + 0.45 * Math.min(1, lamp.day / DEFAULT_CIRCADIAN.dayAtSunrise);
  const t = Math.min(1, Math.max(0, (lamp.night - DEFAULT_CIRCADIAN.nightMin) / (DEFAULT_CIRCADIAN.nightMax - DEFAULT_CIRCADIAN.nightMin)));
  return 0.55 + 0.45 * t;
}

/**
 * The sun's horizontal place on screen from its hour angle: rising at the
 * left edge, culminating in the middle, setting at the right (mirrored south
 * of the equator, where one faces north and the sun moves right to left).
 */
export function sunScreenX(date: Date, events: SolarEvents, lat: number): number {
  const hours = (date.getTime() - events.solarNoon.getTime()) / 3_600_000;
  let halfDay: number;
  if (events.sunrise && events.sunset) halfDay = (events.sunset.getTime() - events.solarNoon.getTime()) / 3_600_000;
  else halfDay = events.kind === 'polar-day' ? 12 : 3;
  halfDay = Math.max(1, halfDay);
  let u = hours / halfDay;
  // Below the horizon the glow drifts back to the middle by local midnight,
  // so northern summer nights fade smoothly instead of jumping sides.
  const uMid = 12 / halfDay;
  if (Math.abs(u) > 1 && uMid > 1.05) u = Math.sign(u) * Math.max(0, 1 - (Math.abs(u) - 1) / (uMid - 1));
  u = Math.max(-1, Math.min(1, u));
  return 0.5 + 0.45 * u * (lat >= 0 ? 1 : -1);
}

/** True while the sun is sinking: from solar noon to the nadir, which rarely falls on midnight. */
function isEvening(date: Date, events: SolarEvents): boolean {
  const hours = (date.getTime() - events.solarNoon.getTime()) / 3_600_000;
  return ((hours % 24) + 24) % 24 < 12;
}

/** Lamp levels, letting last night's schedule finish when bedtime is past midnight. */
function lampAt(date: Date, context: DayContext, lat: number, lon: number, timeZone: string, options: SkyOptions): LampLevels {
  const lamp = lampLevels(date, context.schedule);
  if (lamp.stage !== 'night') return lamp;
  if (parseHHMM(options.bedtime).h >= 12 && parseHHMM(options.latestBedtime).h >= 12) return lamp;
  const before = dayContext(addMinutes(context.day.start, -60), lat, lon, timeZone, options).schedule;
  return date < before.sleep ? lampLevels(date, before) : lamp;
}

export function computeSky(input: SkyInput): SkyState {
  const options = { ...DEFAULT_OPTIONS, ...input.options };
  const { date, lat, lon, timeZone } = input;
  const context = dayContext(date, lat, lon, timeZone, options);
  const sun = sunPosition(date, lat, lon);
  const moon = moonState(date, lat, lon);
  const evening = isEvening(date, context.events);
  const phase = phaseOf(sun.altitude, evening, context.events, date);
  const lamp = lampAt(date, context, lat, lon, timeZone, options);
  const factors = skyWeather(input.weather);

  const rawPalette = skyPalette({
    sunAltitude: sun.altitude,
    sunAzimuth: sun.azimuth,
    lat,
    evening,
    moon,
    weather: factors,
    vibrance: options.vibrance,
    sunX: sunScreenX(date, context.events, lat),
  });
  const identity: ColorFilter = (c) => c;
  const dim = nightDim(lamp);
  const filter = options.circadian ? circadianFilter(lamp.warmth, dim, EMBER_CEILING) : identity;
  const textFilter = options.circadian ? circadianFilter(lamp.warmth, 0.8 + 0.2 * dim) : identity;
  const palette = options.circadian ? filterPalette(rawPalette, filter) : rawPalette;

  return {
    date,
    lat,
    lon,
    timeZone,
    options,
    sun,
    moon,
    evening,
    phase,
    context,
    lamp,
    weather: {
      sample: input.weather ?? null,
      label: input.weather ? weatherLabel(input.weather.weatherCode) : 'Clear',
      factors,
    },
    rawPalette,
    palette,
    filter,
    textFilter,
  };
}

export function themeOf(state: SkyState): ThemeTokens {
  return buildTheme(state.palette, {
    sunAltitude: state.sun.altitude,
    weather: state.weather.factors,
    warmth: state.options.circadian ? state.lamp.warmth : 0,
    filter: state.filter,
    textFilter: state.textFilter,
  });
}

export interface StripSample {
  date: Date;
  top: SkyPalette['zenith'];
  middle: SkyPalette['zenith'];
  bottom: SkyPalette['zenith'];
  day: number;
  night: number;
}

/** Sample the whole local day, e.g. for a timeline. */
export function dayStrip(
  base: Omit<SkyInput, 'date' | 'weather'>,
  date: Date,
  weatherAt: (d: Date) => WeatherSample | null,
  steps = 192,
): StripSample[] {
  const options = { ...DEFAULT_OPTIONS, ...base.options };
  const { day } = dayContext(date, base.lat, base.lon, base.timeZone, options);
  const span = (day.end.getTime() - day.start.getTime()) / 60000;
  const out: StripSample[] = [];
  for (let i = 0; i <= steps; i++) {
    const d = addMinutes(day.start, (span * i) / steps);
    const s = computeSky({ ...base, date: d, weather: weatherAt(d) });
    const p = s.palette;
    const veil = p.cover * p.cloudOpacity;
    const cloud = mix(p.cloudShade, p.cloudLit, 0.5);
    const low = Math.max(0, Math.min(1, (p.sunY - 0.55) / 0.5));
    out.push({
      date: d,
      top: mix(p.zenith, cloud, veil * 0.5),
      middle: averageSky(p),
      bottom: mix(mix(p.horizon, p.horizonSun, 0.55), p.glow, p.glowStrength * 0.45 * low),
      day: s.lamp.day,
      night: s.lamp.night,
    });
  }
  return out;
}
