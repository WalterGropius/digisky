// The two-channel Human Centric Lighting schedule from the original lamp
// project, generalised to any location.
//
// The lamp had a white "day" channel and an amber "night" channel — no RGB,
// because green and especially blue light in the evening suppress melatonin.
//
//  A  nautical dawn → sunrise   night fades out, day rises 0 → 50 %
//  B  sunrise → solar noon      day rises 50 → 100 %       (sine arc)
//  C  solar noon → sunset       day falls 100 → 50 %       (sine arc)
//  D  sunset → night mode       day falls to 0, night rises to 70 %
//  E  night mode                only the night channel; starts ideally 90 min
//                               (at least 28 min) before sleep
//  F  sleep                     ideally 21:00, at the latest 22:00
//  G  transition D              at least 15 min, otherwise as long as possible
//  H  dimming                   night falls 70 → 33 % at h = sleep − ¼·(night mode)
//
// Priorities when the limits collide: (1) sleep as close to the ideal time as
// possible, (2) night mode as close to 90 min as possible, (3) the longest
// transition. Where the sun sets too late for all minimums to fit before the
// latest bedtime (the far north in summer, or polar day), the wind-down
// starts before sunset rather than breaking the bedtime limit.

import { type SolarEvents } from './astro.js';
import { addMinutes, atLocalTime, minutesBetween, type LocalDay } from './time.js';

export interface CircadianOptions {
  /** Ideal bedtime, local "HH:MM". */
  bedtime: string;
  /** Latest acceptable bedtime, local "HH:MM". */
  latestBedtime: string;
  idealNightModeMin: number;
  minNightModeMin: number;
  minTransitionMin: number;
  /** Cap on the time spent at the dimmest level before sleep. */
  maxDimHoldMin: number;
  nightMax: number;
  nightMin: number;
  dayAtSunrise: number;
}

export const DEFAULT_CIRCADIAN: CircadianOptions = {
  bedtime: '21:00',
  latestBedtime: '22:00',
  idealNightModeMin: 90,
  minNightModeMin: 28,
  minTransitionMin: 15,
  maxDimHoldMin: 33,
  nightMax: 0.7,
  nightMin: 0.33,
  dayAtSunrise: 0.5,
};

export interface LampSchedule {
  nauticalDawn: Date;
  sunrise: Date;
  solarNoon: Date;
  sunset: Date | null;
  /** When the night channel starts rising (sunset, or earlier if it must). */
  windDown: Date;
  nightMode: Date;
  /** "h": the night channel reaches its minimum. */
  dim: Date;
  sleep: Date;
  nightModeMinutes: number;
  transitionMinutes: number;
  /** True when the transition had to start before sunset. */
  beforeSunset: boolean;
  notes: string[];
}

export interface LampLevels {
  /** White / daylight channel 0..1 */
  day: number;
  /** Amber / night channel 0..1 */
  night: number;
  /** Share of light coming from the amber channel, 0..1 */
  warmth: number;
  stage: 'night' | 'dawn' | 'morning' | 'afternoon' | 'wind-down' | 'night-mode' | 'sleep';
}

const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
const frac = (now: Date, a: Date, b: Date) => {
  const span = b.getTime() - a.getTime();
  return span <= 0 ? 1 : (now.getTime() - a.getTime()) / span;
};
const clampDate = (d: Date, lo: Date, hi: Date) => new Date(Math.min(Math.max(d.getTime(), lo.getTime()), hi.getTime()));

export function lampSchedule(
  events: SolarEvents,
  day: LocalDay,
  timeZone: string,
  opts: Partial<CircadianOptions> = {},
): LampSchedule {
  const o = { ...DEFAULT_CIRCADIAN, ...opts };
  const notes: string[] = [];
  const idealSleep = atLocalTime(day, o.bedtime, timeZone);
  let latestSleep = atLocalTime(day, o.latestBedtime, timeZone);
  if (latestSleep < idealSleep) latestSleep = idealSleep;

  const noon = events.solarNoon;
  // Synthesise missing events for polar days and nights.
  const sunrise = events.sunrise ?? (events.kind === 'polar-day' ? day.start : noon);
  const sunset = events.sunset ?? (events.kind === 'polar-day' ? null : noon);
  const nauticalDawn = events.nauticalDawn ?? addMinutes(sunrise, events.kind === 'polar-day' ? 0 : -60);
  if (events.kind === 'polar-day') notes.push('The sun does not set today; the evening follows your bedtime alone.');
  if (events.kind === 'polar-night') notes.push('The sun does not rise today; daylight peaks at solar noon.');

  const minTail = o.minTransitionMin + o.minNightModeMin;
  // (1) Sleep at the ideal time unless sunset forces it later, never past the latest.
  const earliestFeasible = sunset ? addMinutes(sunset, minTail) : latestSleep;
  const sleep = clampDate(earliestFeasible, idealSleep, latestSleep);
  if (sleep > idealSleep) notes.push('Late sunset pushes bedtime past the ideal.');

  // If even that is not enough, begin the wind-down before sunset.
  const latestWindDown = addMinutes(sleep, -minTail);
  const windDown = sunset && sunset < latestWindDown ? sunset : latestWindDown;
  const beforeSunset = !!sunset && windDown < sunset;
  if (beforeSunset) notes.push('Sunset is too late for the minimums; the wind-down starts before it.');

  // (2) Night mode as close to 90 min as possible, (3) leaving ≥ 15 min of transition.
  const available = minutesBetween(windDown, sleep) - o.minTransitionMin;
  const nightModeMinutes = Math.min(o.idealNightModeMin, Math.max(o.minNightModeMin, available));
  const nightMode = addMinutes(sleep, -nightModeMinutes);
  const transitionMinutes = minutesBetween(windDown, nightMode);
  const dimHold = Math.min(0.25 * nightModeMinutes, o.maxDimHoldMin);
  const dim = addMinutes(sleep, -dimHold);

  return {
    nauticalDawn: nauticalDawn < sunrise ? nauticalDawn : addMinutes(sunrise, -1),
    sunrise,
    solarNoon: noon,
    sunset: events.sunset,
    windDown,
    nightMode,
    dim,
    sleep,
    nightModeMinutes,
    transitionMinutes,
    beforeSunset,
    notes,
  };
}

export function lampLevels(now: Date, s: LampSchedule, opts: Partial<CircadianOptions> = {}): LampLevels {
  const o = { ...DEFAULT_CIRCADIAN, ...opts };
  let day = 0;
  let night = 0;
  let stage: LampLevels['stage'];

  if (now < s.nauticalDawn) {
    night = o.nightMin;
    stage = 'night';
  } else if (now < s.sunrise) {
    const t = ease(frac(now, s.nauticalDawn, s.sunrise));
    night = o.nightMin * (1 - t);
    day = o.dayAtSunrise * t;
    stage = 'dawn';
  } else if (now < s.solarNoon && s.solarNoon < s.windDown) {
    const t = frac(now, s.sunrise, s.solarNoon);
    day = o.dayAtSunrise + (1 - o.dayAtSunrise) * Math.sin((Math.PI / 2) * t);
    stage = 'morning';
  } else if (now < s.windDown) {
    const t = frac(now, s.solarNoon, s.windDown);
    day = o.dayAtSunrise + (1 - o.dayAtSunrise) * Math.cos((Math.PI / 2) * t);
    stage = 'afternoon';
  } else if (now < s.nightMode) {
    const t = ease(frac(now, s.windDown, s.nightMode));
    // The afternoon arc always lands at the sunrise level when the wind-down begins.
    day = o.dayAtSunrise * (1 - t);
    night = o.nightMax * t;
    stage = 'wind-down';
  } else if (now < s.dim) {
    const t = ease(frac(now, s.nightMode, s.dim));
    night = o.nightMax + (o.nightMin - o.nightMax) * t;
    stage = 'night-mode';
  } else if (now < s.sleep) {
    night = o.nightMin;
    stage = 'night-mode';
  } else {
    night = o.nightMin;
    stage = 'sleep';
  }

  const total = day + night;
  return { day, night, warmth: total > 0 ? night / total : 1, stage };
}
