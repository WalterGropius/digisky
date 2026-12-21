import { useEffect, useRef, useState, type ReactNode } from 'react';
import { WEATHER_PRESETS, zonedParts, zonedTimeToUtc, type ThemeTokens, type WeatherPresetId } from '../engine/index';
import type { LocateStatus } from './hooks';
import { searchPlaces, type Place, type SearchResult } from './location';

export interface Settings {
  circadian: boolean;
  bedtime: string;
  latestBedtime: string;
  vibrance: number;
  motion: boolean;
  weather: 'live' | WeatherPresetId;
}

export const DEFAULT_SETTINGS: Settings = {
  circadian: true,
  bedtime: '21:00',
  latestBedtime: '22:00',
  vibrance: 0.92,
  motion: true,
  weather: 'live',
};

function Sheet({ title, onClose, children, id }: { title: string; onClose: () => void; children: ReactNode; id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Once, on opening: the page re-renders every 20 s and must not take the
  // focus from whatever is being typed.
  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet card" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1} ref={ref}>
        <header className="sheet-head">
          <h2 id={`${id}-title`}>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

const SOURCE: Record<Place['source'], string> = {
  manual: 'Chosen place',
  precise: 'Precise location',
  ip: 'Approximate, from your network',
  timezone: 'Estimated from your time zone',
};

interface SettingsProps {
  settings: Settings;
  onChange: (s: Settings) => void;
  place: Place;
  locateStatus: LocateStatus;
  onPrecise: () => void;
  onAutomatic: () => void;
  onChoose: (r: SearchResult) => void;
  weatherError: string | null;
  shown: Date;
  onPickDate: (d: Date) => void;
  onClose: () => void;
}

export function SettingsSheet(p: SettingsProps) {
  const { settings: s, onChange } = p;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...s, [k]: v });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const ac = new AbortController();
    const id = window.setTimeout(async () => {
      setSearching(true);
      try {
        setResults(await searchPlaces(query.trim(), ac.signal));
      } catch {
        /* aborted */
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => {
      ac.abort();
      window.clearTimeout(id);
    };
  }, [query]);

  const tz = p.place.timeZone;
  const parts = zonedParts(p.shown, tz);
  const iso = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const jump = (month: number, day: number) => {
    p.onPickDate(zonedTimeToUtc(parts.year, month, day, parts.hour, parts.minute, tz));
  };

  return (
    <Sheet title="Settings" id="settings" onClose={p.onClose}>
      <section className="setting-group">
        <h3>Location</h3>
        <p className="place-line">
          <strong>{p.place.name ?? `${p.place.lat.toFixed(2)}°, ${p.place.lon.toFixed(2)}°`}</strong>
          {p.place.country ? <span className="muted">, {p.place.country}</span> : null}
          <span className="muted small block">{SOURCE[p.place.source]} · {tz}</span>
        </p>
        <div className="row">
          {p.place.source !== 'precise' && (
            <button className="button" onClick={p.onPrecise} disabled={p.locateStatus === 'locating'}>
              {p.locateStatus === 'locating' ? 'Locating…' : 'Use precise location'}
            </button>
          )}
          {(p.place.source === 'manual' || p.place.source === 'precise') && (
            <button className="button button-quiet" onClick={p.onAutomatic}>
              Automatic
            </button>
          )}
        </div>
        {p.locateStatus === 'denied' && <p className="small muted">Location was not shared — using an estimate instead.</p>}
        <div className="search">
          <input
            className="field"
            type="search"
            placeholder="See the sky somewhere else…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search for a place"
          />
          {(results.length > 0 || searching) && (
            <ul className="search-results">
              {searching && results.length === 0 && <li className="muted small">Searching…</li>}
              {results.map((r) => (
                <li key={`${r.lat},${r.lon}`}>
                  <button
                    onClick={() => {
                      p.onChoose(r);
                      setQuery('');
                      setResults([]);
                    }}
                  >
                    <span>{r.name}</span>
                    <span className="muted small">{r.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="setting-group">
        <h3>Weather</h3>
        <div className="segmented" role="radiogroup" aria-label="Weather">
          {(['live', ...Object.keys(WEATHER_PRESETS)] as Settings['weather'][]).map((id) => (
            <button key={id} role="radio" aria-checked={s.weather === id} className={s.weather === id ? 'on' : ''} onClick={() => set('weather', id)}>
              {id === 'live' ? 'Live' : WEATHER_PRESETS[id].label}
            </button>
          ))}
        </div>
        {s.weather === 'live' && p.weatherError && <p className="small muted">Live weather unavailable ({p.weatherError}) — showing a clear sky.</p>}
      </section>

      <section className="setting-group">
        <h3>Evening light</h3>
        <label className="switch switch-row">
          <span>
            Circadian filter
            <span className="small muted block">After sunset the interface sheds blue and green and warms to amber, the way the lamp's night channel did.</span>
          </span>
          <input type="checkbox" checked={s.circadian} onChange={(e) => set('circadian', e.target.checked)} />
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </label>
        <div className="row two">
          <label className="field-label">
            Bedtime
            <input className="field" type="time" value={s.bedtime} onChange={(e) => e.target.value && set('bedtime', e.target.value)} />
          </label>
          <label className="field-label">
            Latest bedtime
            <input className="field" type="time" value={s.latestBedtime} onChange={(e) => e.target.value && set('latestBedtime', e.target.value)} />
          </label>
        </div>
      </section>

      <section className="setting-group">
        <h3>Look</h3>
        <label className="field-label">
          Vibrance <span className="muted small">{Math.round(s.vibrance * 100)}%</span>
          <input type="range" min={0.3} max={1.4} step={0.01} value={s.vibrance} onChange={(e) => set('vibrance', Number(e.target.value))} />
        </label>
        <label className="switch switch-row">
          <span>Drifting clouds</span>
          <input type="checkbox" checked={s.motion} onChange={(e) => set('motion', e.target.checked)} />
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </label>
      </section>

      <section className="setting-group">
        <h3>Preview a date</h3>
        <div className="row">
          <input
            className="field"
            type="date"
            value={iso}
            onChange={(e) => {
              const [y, m, d] = e.target.value.split('-').map(Number);
              if (y && m && d) p.onPickDate(zonedTimeToUtc(y, m, d, parts.hour, parts.minute, tz));
            }}
            aria-label="Date"
          />
        </div>
        <div className="row wrap">
          <button className="chip" onClick={() => jump(3, 20)}>Equinox</button>
          <button className="chip" onClick={() => jump(6, 21)}>Midsummer</button>
          <button className="chip" onClick={() => jump(9, 22)}>Autumn</button>
          <button className="chip" onClick={() => jump(12, 21)}>Midwinter</button>
        </div>
      </section>
    </Sheet>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="chip"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1400);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export function TokensSheet({ theme, onClose }: { theme: ThemeTokens; onClose: () => void }) {
  const origin = typeof location !== 'undefined' ? location.origin : '';
  const css = Object.entries(theme.vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n');
  const snippets = [
    { label: 'One line of CSS — location from the visitor’s IP, refreshed on load', code: `<link rel="stylesheet" href="${origin}/theme.css">` },
    { label: 'Live script — follows the sky minute by minute, opt-in precise location', code: `<script src="${origin}/digisky.js" data-circadian="on" defer></script>` },
    { label: 'JSON', code: `${origin}/theme.json?lat=50.08&lon=14.42` },
  ];
  const swatches: [string, string][] = [
    ['ink', theme.colors.ink],
    ['ink-muted', theme.colors.inkMuted],
    ['surface-solid', theme.colors.surfaceSolid],
    ['accent', theme.colors.accent],
    ['zenith', theme.colors.zenith],
    ['upper', theme.colors.upper],
    ['horizon', theme.colors.horizon],
    ['horizon-sun', theme.colors.horizonSun],
    ['glow', theme.colors.glow],
  ];
  return (
    <Sheet title="Use it in your interface" id="tokens" onClose={onClose}>
      <p className="muted">
        One mode instead of light and dark. Every value below is recomputed from the sun, the clouds and the clock, and
        each text colour is checked against its background.
      </p>
      <div className="swatches">
        {swatches.map(([name, value]) => (
          <div key={name} className="swatch">
            <span className="swatch-chip" style={{ background: value }} />
            <span className="small">{name}</span>
            <code className="small muted">{value}</code>
          </div>
        ))}
      </div>
      {snippets.map((s) => (
        <div key={s.label} className="snippet">
          <div className="snippet-head">
            <span className="small muted">{s.label}</span>
            <Copy text={s.code} />
          </div>
          <pre>
            <code>{s.code}</code>
          </pre>
        </div>
      ))}
      <div className="snippet">
        <div className="snippet-head">
          <span className="small muted">Right now</span>
          <Copy text={`:root {\n  color-scheme: ${theme.scheme};\n${css}\n}`} />
        </div>
        <pre className="tall">
          <code>{`:root {\n  color-scheme: ${theme.scheme};\n${css}\n}`}</code>
        </pre>
      </div>
    </Sheet>
  );
}
