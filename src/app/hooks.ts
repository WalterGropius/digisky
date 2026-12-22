import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchWeather, guessTimeZone, isValidTimeZone, type WeatherData } from '../engine/index';
import {
  browserTimeZone,
  ipPlace,
  parsePlace,
  preciseOptIn,
  precisePlace,
  reverseGeocode,
  savedPlace,
  savePlace,
  setPreciseOptIn,
  timeZonePlace,
  type Place,
  type SearchResult,
} from './location';

export function useStoredState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...initial, ...(JSON.parse(raw) as T) } : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode */
    }
  }, [key, value]);
  return [value, setValue];
}

export type LocateStatus = 'idle' | 'locating' | 'denied';

/** A place given in the URL (?lat=&lon=&tz=&name=) — shown, not saved. */
export function urlPlace(): Place | null {
  const q = new URLSearchParams(location.search);
  const at = parsePlace(q.get('lat') || 'none', q.get('lon') || 'none');
  if (!at) return null;
  const tz = q.get('tz');
  return {
    ...at,
    name: q.get('name') ?? undefined,
    timeZone: isValidTimeZone(tz) ? tz : guessTimeZone(at.lon, browserTimeZone()),
    zoneGuessed: !isValidTimeZone(tz),
    source: 'manual',
  };
}

export function useLocation() {
  const [place, setPlace] = useState<Place>(() => urlPlace() ?? savedPlace() ?? timeZonePlace());
  const [status, setStatus] = useState<LocateStatus>('idle');
  const generation = useRef(0);

  const locatePrecise = useCallback(async () => {
    const gen = ++generation.current;
    setStatus('locating');
    try {
      const p = await precisePlace();
      if (gen !== generation.current) return;
      setPreciseOptIn(true);
      savePlace(null);
      setPlace(p);
      setStatus('idle');
      const named = await reverseGeocode(p.lat, p.lon);
      setPlace((cur) => (cur.source === 'precise' && cur.lat === p.lat ? { ...cur, ...named } : cur));
    } catch {
      if (gen === generation.current) setStatus('denied');
    }
  }, []);

  const automatic = useCallback(async () => {
    const gen = ++generation.current;
    const ip = await ipPlace();
    if (gen !== generation.current) return;
    if (ip) setPlace(ip);
    // Only the opt-in counts: the browser keeps its permission after someone
    // goes back to "Automatic", and that must not switch it on again.
    if (preciseOptIn()) await locatePrecise();
  }, [locatePrecise]);

  useEffect(() => {
    if (urlPlace() || savedPlace()) return;
    void automatic();
  }, [automatic]);

  const choose = useCallback((r: SearchResult) => {
    generation.current++;
    const p: Place = {
      lat: r.lat,
      lon: r.lon,
      name: r.name,
      country: r.country,
      timeZone: isValidTimeZone(r.timeZone) ? r.timeZone : guessTimeZone(r.lon, browserTimeZone()),
      zoneGuessed: !isValidTimeZone(r.timeZone),
      source: 'manual',
    };
    savePlace(p);
    setPlace(p);
    setStatus('idle');
  }, []);

  const reset = useCallback(() => {
    savePlace(null);
    setPreciseOptIn(false);
    setPlace(timeZonePlace());
    setStatus('idle');
    void automatic();
  }, [automatic]);

  /** The weather service knows the zone of any coordinate; trust it for GPS fixes and bare coordinates. */
  const adoptTimeZone = useCallback((tz: string | undefined) => {
    if (!isValidTimeZone(tz)) return;
    setPlace((cur) => ((cur.source === 'precise' || cur.zoneGuessed) && cur.timeZone !== tz ? { ...cur, timeZone: tz } : cur));
  }, []);

  return { place, status, locatePrecise, choose, reset, adoptTimeZone };
}

const WEATHER_TTL = 15 * 60 * 1000;

export function useWeather(lat: number, lon: number) {
  const key = `digisky:wx:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const [data, setData] = useState<WeatherData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    let cached: WeatherData | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) cached = JSON.parse(raw) as WeatherData;
      // Older than its own forecast: better no weather than last week's.
      if (cached && Date.now() > (cached.hourly.time.at(-1) ?? 0)) cached = null;
    } catch {
      /* ignore */
    }
    setData(cached);
    setError(null);

    const load = async () => {
      try {
        const fresh = await fetchWeather(lat, lon, ac.signal);
        if (cancelled) return;
        setData(fresh);
        setError(null);
        try {
          localStorage.setItem(key, JSON.stringify(fresh));
        } catch {
          /* quota */
        }
      } catch (e) {
        if (!cancelled && !ac.signal.aborted) setError(e instanceof Error ? e.message : 'Weather unavailable');
      }
    };
    if (!cached || Date.now() - cached.fetchedAt > WEATHER_TTL) void load();
    const id = window.setInterval(load, WEATHER_TTL);
    return () => {
      cancelled = true;
      ac.abort();
      window.clearInterval(id);
    };
  }, [key, lat, lon]);

  return { data, error };
}

/** A clock that ticks on the minute boundary (and every 20 s for smooth colour). */
export function useNow(intervalMs = 20000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    const onVisible = () => !document.hidden && setNow(new Date());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);
  return now;
}

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}
