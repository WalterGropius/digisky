import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  computeSky,
  dayStrip,
  formatClock,
  formatDate,
  localDay,
  parseHHMM,
  sampleWeather,
  themeOf,
  WEATHER_PRESETS,
  zonedParts,
  zonedTimeToUtc,
  type SkyOptions,
  type SkyState,
} from '../engine/index';
import { useLocation, useNow, usePrefersReducedMotion, useStoredState, useWeather } from './hooks';
import { PreviewCard } from './PreviewCard';
import { DEFAULT_SETTINGS, SettingsSheet, TokensSheet, type Settings } from './Sheets';
import { SkyCanvas } from './SkyCanvas';
import { Stars } from './Stars';
import { Timeline } from './Timeline';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** ?date=YYYY-MM-DD&at=HH:MM opens a preview of that moment. */
function urlMoment(timeZone: string): Date | null {
  const q = new URLSearchParams(location.search);
  const at = q.get('at');
  const date = q.get('date');
  if (!at && !date) return null;
  const today = zonedParts(new Date(), timeZone);
  const [y, m, d] = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split('-').map(Number) : [today.year, today.month, today.day];
  const { h, m: min } = at ? parseHHMM(at) : { h: today.hour, m: today.minute };
  return zonedTimeToUtc(y, m, d, h, min, timeZone);
}

function urlWeather(): Settings['weather'] | null {
  const w = new URLSearchParams(location.search).get('weather');
  return w && (w === 'live' || w in WEATHER_PRESETS) ? (w as Settings['weather']) : null;
}

function describeSun(state: SkyState): string {
  const a = state.sun.altitude;
  if (a >= 0.5) return `Sun ${a.toFixed(0)}° above the horizon`;
  if (a > -0.5) return 'Sun on the horizon';
  return `Sun ${Math.abs(a).toFixed(a > -10 ? 1 : 0)}° below the horizon`;
}

function describeLamp(state: SkyState): string {
  const { schedule, events } = state.context;
  const tz = state.timeZone;
  switch (state.lamp.stage) {
    case 'night':
      return `Night light until nautical dawn at ${formatClock(events.nauticalDawn ?? schedule.nauticalDawn, tz)}`;
    case 'dawn':
      return `Dawn — daylight rising, ember fading until sunrise at ${formatClock(schedule.sunrise, tz)}`;
    case 'morning':
      return `Daylight climbing to its peak at ${formatClock(schedule.solarNoon, tz)}`;
    case 'afternoon':
      return `Daylight easing towards ${schedule.beforeSunset || !schedule.sunset ? 'an early wind-down' : 'sunset'} at ${formatClock(schedule.windDown, tz)}`;
    case 'wind-down':
      return `Wind-down — night mode at ${formatClock(schedule.nightMode, tz)}`;
    case 'night-mode':
      return `Night mode, blue-free — sleep at ${formatClock(schedule.sleep, tz)}`;
    case 'sleep':
      return 'Past bedtime — ember at its lowest';
  }
}

function useGrain() {
  return useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return `url(${c.toDataURL('image/png')})`;
  }, []);
}

export function App() {
  const loc = useLocation();
  const { place } = loc;
  const [stored, setSettings] = useStoredState('digisky:settings', DEFAULT_SETTINGS);
  const [weatherFromUrl, setWeatherFromUrl] = useState(urlWeather);
  const settings = weatherFromUrl ? { ...stored, weather: weatherFromUrl } : stored;
  const reducedMotion = usePrefersReducedMotion();
  const now = useNow();
  const [preview, setPreview] = useState<Date | null>(() => urlMoment(place.timeZone));
  const [playing, setPlaying] = useState(false);
  const [sheet, setSheet] = useState<'settings' | 'tokens' | null>(null);
  const weather = useWeather(place.lat, place.lon);
  const grain = useGrain();

  // The zone may arrive late (IP, weather); keep ?at= on the clock of the place
  // until the viewer picks another moment.
  const fromUrl = useRef(preview);
  useEffect(() => {
    const before = fromUrl.current;
    const at = urlMoment(place.timeZone);
    fromUrl.current = at;
    setPreview((cur) => (cur && cur === before ? at : cur));
  }, [place.timeZone]);

  const { adoptTimeZone } = loc;
  useEffect(() => adoptTimeZone(weather.data?.timezone), [adoptTimeZone, weather.data?.timezone]);

  const shown = preview ?? now;
  const live = preview === null;
  const options: SkyOptions = useMemo(
    () => ({
      circadian: settings.circadian,
      bedtime: settings.bedtime,
      latestBedtime: settings.latestBedtime,
      vibrance: settings.vibrance,
    }),
    [settings.circadian, settings.bedtime, settings.latestBedtime, settings.vibrance],
  );
  const weatherAt = useCallback(
    (d: Date) => (settings.weather === 'live' ? sampleWeather(weather.data, d) : WEATHER_PRESETS[settings.weather].sample),
    [settings.weather, weather.data],
  );

  const state = useMemo(
    () => computeSky({ date: shown, lat: place.lat, lon: place.lon, timeZone: place.timeZone, weather: weatherAt(shown), options }),
    [shown, place.lat, place.lon, place.timeZone, weatherAt, options],
  );
  const theme = useMemo(() => themeOf(state), [state]);

  const dayKey = localDay(shown, place.timeZone).key;
  const strip = useMemo(
    () => dayStrip({ lat: place.lat, lon: place.lon, timeZone: place.timeZone, options }, shown, weatherAt),
    // Recompute per day, not per minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayKey, place.lat, place.lon, place.timeZone, options, weatherAt],
  );

  // Paint the tokens onto the document.
  useLayoutEffect(() => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(k, v);
    root.style.colorScheme = theme.scheme;
    root.dataset.scheme = theme.scheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.colors.zenith);
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle('instant', !live);
  }, [live]);

  // Time-lapse: one hour per second.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      setPreview((prev) => {
        const base = prev ?? new Date();
        const day = localDay(base, place.timeZone);
        let next = base.getTime() + dt * 3_600_000;
        if (next >= day.end.getTime()) next = day.start.getTime();
        return new Date(next);
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, place.timeZone]);

  const goLive = useCallback(() => {
    setPlaying(false);
    setPreview(null);
  }, []);
  const scrub = useCallback((d: Date) => {
    setPlaying(false);
    setPreview(d);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sheet) goLive();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goLive, sheet]);

  const placeName = place.name ?? `${place.lat.toFixed(1)}°, ${place.lon.toFixed(1)}°`;
  const approximate = place.source === 'ip' || place.source === 'timezone';
  const wx = state.weather.sample;
  const weatherText =
    settings.weather === 'live'
      ? weather.data
        ? `${state.weather.label}${wx?.temperature != null ? `, ${Math.round(wx.temperature)} °C` : ''}`
        : weather.error
          ? 'Weather unavailable'
          : 'Reading the weather…'
      : `${WEATHER_PRESETS[settings.weather].label} (preview)`;
  const showMoon = state.sun.altitude < 2 && state.moon.altitude > 0;

  return (
    <>
      <div className="sky-fallback" aria-hidden="true" />
      <SkyCanvas palette={state.palette} motion={settings.motion && !reducedMotion && !playing} immediate={!live} />
      <Stars state={state} />
      <div className="grain" style={{ backgroundImage: grain }} aria-hidden="true" />

      <div className="shell">
        <header className="topbar">
          <div className="wordmark" aria-label="digisky">
            digisky
          </div>
          <nav className="top-actions">
            <button className="pill" onClick={() => setSheet('settings')} title="Change location">
              <span className={`pin ${approximate ? 'pin-approx' : ''}`} aria-hidden="true" />
              <span>{placeName}</span>
              {approximate && <span className="muted small">approx.</span>}
            </button>
            <button className="pill" onClick={() => setSheet('tokens')}>
              Tokens
            </button>
            <button className="icon-button" onClick={() => setSheet('settings')} aria-label="Settings">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                <circle cx="10.5" cy="4.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <circle cx="5.5" cy="11.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>
          </nav>
        </header>

        <main className="stage">
          <section className="hero" aria-live="polite">
            <p className="eyebrow">
              {!live && <span className="badge">Preview</span>}
              <span>{formatDate(shown, place.timeZone)}</span>
              <span className="dot" aria-hidden="true" />
              <span className="tabular">{formatClock(shown, place.timeZone)}</span>
            </p>
            <h1 className="phase">{state.phase.label}</h1>
            <p className="lede">
              {describeSun(state)}. {weatherText}.
              {showMoon && (
                <>
                  {' '}
                  {state.moon.phaseName}, {pct(state.moon.illumination)} lit.
                </>
              )}
            </p>
            <div className="lamp" aria-label="Lamp channels">
              <div className="meter">
                <span className="meter-label small">Daylight</span>
                <span className="meter-track"><span className="meter-fill meter-day" style={{ width: pct(state.lamp.day) }} /></span>
                <span className="small tabular">{pct(state.lamp.day)}</span>
              </div>
              <div className="meter">
                <span className="meter-label small">Ember</span>
                <span className="meter-track"><span className="meter-fill meter-night" style={{ width: pct(state.lamp.night) }} /></span>
                <span className="small tabular">{pct(state.lamp.night)}</span>
              </div>
              <p className="small muted lamp-stage">
                {settings.circadian ? describeLamp(state) : 'Circadian filter off — true sky colours all night'}
              </p>
            </div>
          </section>

          <PreviewCard state={state} />
        </main>

        <Timeline
          strip={strip}
          context={state.context}
          timeZone={place.timeZone}
          shown={shown}
          now={now}
          live={live}
          playing={playing}
          onScrub={scrub}
          onLive={goLive}
          onTogglePlay={() => {
            if (playing) setPlaying(false);
            else {
              if (live) setPreview(new Date());
              setPlaying(true);
            }
          }}
        />

        <footer className="credits small">
          Sun and moon computed on your device · weather by{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Open-Meteo
          </a>
        </footer>
      </div>

      {sheet === 'settings' && (
        <SettingsSheet
          settings={settings}
          onChange={(next) => {
            setWeatherFromUrl(null);
            setSettings(next);
          }}
          place={place}
          locateStatus={loc.status}
          onPrecise={loc.locatePrecise}
          onAutomatic={loc.reset}
          onChoose={loc.choose}
          weatherError={weather.error}
          shown={shown}
          onPickDate={(d) => {
            setPlaying(false);
            setPreview(d);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'tokens' && <TokensSheet theme={theme} onClose={() => setSheet(null)} />}
    </>
  );
}
