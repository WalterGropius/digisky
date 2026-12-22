// digisky.js — drop into any page to make it follow the sky.
//
//   <script src="https://…/digisky.js" defer></script>
//
// data-attributes on the script tag:
//   data-lat / data-lon / data-tz   fixed location (else IP, then time zone)
//   data-precise="on"               ask for the browser's precise location
//   data-circadian="off"            keep true sky colours after sunset
//   data-bedtime="21:00"            ideal bedtime;  data-latest="22:00"
//   data-vibrance="0.9"
//   data-background="off"           only set variables, leave <html> alone
//
// Sets --sky-* custom properties and color-scheme on <html>, refreshes every
// minute, and fires a `digisky:change` event with the theme.

import { browserTimeZone, parsePlace, timeZonePlace } from './app/location';
import {
  computeSky,
  DEFAULT_OPTIONS,
  fetchWeather,
  guessTimeZone,
  isValidTimeZone,
  sampleWeather,
  themeOf,
  type ThemeTokens,
  type WeatherData,
} from './engine/index';

declare global {
  interface Window {
    digisky?: { theme: ThemeTokens | null; refresh: () => void };
  }
}

(() => {
  const script = document.currentScript as HTMLScriptElement | null;
  const ds = script?.dataset ?? {};
  const origin = script?.src ? new URL(script.src).origin : location.origin;
  const options = {
    circadian: ds.circadian !== 'off',
    bedtime: ds.bedtime || DEFAULT_OPTIONS.bedtime,
    latestBedtime: ds.latest || DEFAULT_OPTIONS.latestBedtime,
    vibrance: ds.vibrance ? Number(ds.vibrance) : DEFAULT_OPTIONS.vibrance,
  };
  if (!Number.isFinite(options.vibrance)) options.vibrance = DEFAULT_OPTIONS.vibrance;
  const fixed = ds.lat && ds.lon ? parsePlace(ds.lat, ds.lon) : null;
  const fixedZone = fixed && isValidTimeZone(ds.tz) ? ds.tz : null;
  let place = fixed
    ? { ...fixed, timeZone: fixedZone ?? guessTimeZone(fixed.lon, browserTimeZone()) }
    : timeZonePlace();
  let weather: WeatherData | null = null;
  const api = { theme: null as ThemeTokens | null, refresh: render };
  window.digisky = api;

  function render() {
    const date = new Date();
    const state = computeSky({ ...place, date, weather: sampleWeather(weather, date), options });
    const theme = themeOf(state);
    const root = document.documentElement;
    for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(k, v);
    root.style.setProperty('--sky-phase', `"${state.phase.id}"`);
    root.style.colorScheme = theme.scheme;
    if (ds.background !== 'off') {
      root.style.background = `${theme.gradient}, ${theme.colors.bg}`;
      root.style.backgroundAttachment = 'fixed';
      root.style.color = theme.colors.ink;
      root.style.minHeight = '100%';
    }
    api.theme = theme;
    window.dispatchEvent(new CustomEvent('digisky:change', { detail: { theme, phase: state.phase, lamp: state.lamp } }));
  }

  async function loadWeather() {
    try {
      weather = await fetchWeather(place.lat, place.lon);
      if (!fixedZone && weather.timezone && isValidTimeZone(weather.timezone)) place = { ...place, timeZone: weather.timezone };
      render();
    } catch {
      /* keep going with a clear sky */
    }
  }

  async function locate() {
    if (fixed) return;
    try {
      const res = await fetch(`${origin}/api/geo`);
      if (res.ok) {
        const j = (await res.json()) as { lat: number; lon: number; timezone?: string };
        place = { lat: j.lat, lon: j.lon, timeZone: isValidTimeZone(j.timezone) ? j.timezone : place.timeZone };
      }
    } catch {
      /* time-zone estimate stands */
    }
    if (ds.precise === 'on' && 'geolocation' in navigator) {
      await new Promise<void>((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (p) => {
            place = { ...place, lat: p.coords.latitude, lon: p.coords.longitude };
            resolve();
          },
          () => resolve(),
          { timeout: 10000, maximumAge: 1800000 },
        ),
      );
    }
  }

  render();
  void locate().then(() => {
    render();
    return loadWeather();
  });
  window.setInterval(render, 60_000);
  window.setInterval(loadWeather, 15 * 60_000);
})();
