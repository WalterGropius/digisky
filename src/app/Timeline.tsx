import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { atLocalTime, formatClock, labToRgb, mix, type DayContext, type StripSample } from '../engine/index';

interface Props {
  strip: StripSample[];
  context: DayContext;
  timeZone: string;
  shown: Date;
  now: Date;
  live: boolean;
  playing: boolean;
  onScrub: (d: Date) => void;
  onLive: () => void;
  onTogglePlay: () => void;
}

const ROWS = 28;

function drawStrip(canvas: HTMLCanvasElement, strip: StripSample[]) {
  const w = strip.length;
  canvas.width = w;
  canvas.height = ROWS;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, ROWS);
  for (let x = 0; x < w; x++) {
    const s = strip[x];
    for (let y = 0; y < ROWS; y++) {
      const t = y / (ROWS - 1);
      const c = t < 0.5 ? mix(s.top, s.middle, t * 2) : mix(s.middle, s.bottom, (t - 0.5) * 2);
      const [r, g, b] = labToRgb(c);
      const i = (y * w + x) * 4;
      img.data[i] = r * 255;
      img.data[i + 1] = g * 255;
      img.data[i + 2] = b * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function Timeline({ strip, context, timeZone, shown, now, live, playing, onScrub, onLive, onTogglePlay }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 1000));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { day, schedule, events } = context;
  const start = day.start.getTime();
  const span = day.end.getTime() - start;
  const pos = (d: Date | null | undefined) => (d ? (d.getTime() - start) / span : NaN);

  useEffect(() => {
    if (canvasRef.current && strip.length) drawStrip(canvasRef.current, strip);
  }, [strip]);

  const curves = useMemo(() => {
    const pts = (key: 'day' | 'night') =>
      strip.map((s, i) => `${((i / (strip.length - 1)) * 1000).toFixed(1)},${(100 - s[key] * 88 - 6).toFixed(1)}`).join(' ');
    return { day: pts('day'), night: pts('night') };
  }, [strip]);

  const compact = width < 560;
  const markers = useMemo(() => {
    const list = [
      { id: 'dawn', label: 'Nautical dawn', short: 'Dawn', at: events.nauticalDawn },
      { id: 'sunrise', label: 'Sunrise', short: 'Rise', at: events.sunrise },
      { id: 'noon', label: 'Solar noon', short: 'Noon', at: events.solarNoon },
      { id: 'sunset', label: 'Sunset', short: 'Set', at: events.sunset },
      { id: 'night', label: 'Night mode', short: 'Night', at: schedule.nightMode },
      { id: 'sleep', label: 'Sleep', short: 'Sleep', at: schedule.sleep },
    ]
      .map((m) => ({ ...m, x: pos(m.at) }))
      .filter((m) => m.at && m.x >= 0 && m.x <= 1);
    // Pack labels into as few rows as possible without overlap.
    const ends: number[] = [];
    return list.map((m) => {
      const half = (compact ? 42 : Math.max(52, m.label.length * 7 + 8)) / 2;
      const left = m.x * width - half;
      let row = ends.findIndex((end) => end + 10 <= left);
      if (row === -1) row = ends.length < 3 ? ends.length : ends.indexOf(Math.min(...ends));
      ends[row] = m.x * width + half;
      return { ...m, row };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, schedule, start, span, width, compact]);
  const rows = Math.max(1, ...markers.map((m) => m.row + 1));

  const shownX = Math.min(1, Math.max(0, pos(shown)));
  const nowX = pos(now);

  const fromClient = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return new Date(start + f * span);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    onScrub(fromClient(e.clientX));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) onScrub(fromClient(e.clientX));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = (e.shiftKey ? 60 : 15) * 60000;
    let next: number | null = null;
    if (e.key === 'ArrowLeft') next = shown.getTime() - step;
    if (e.key === 'ArrowRight') next = shown.getTime() + step;
    if (e.key === 'Home') next = start;
    if (e.key === 'End') next = start + span - 60000;
    if (e.key === 'Escape') return onLive();
    if (next !== null) {
      e.preventDefault();
      onScrub(new Date(Math.min(start + span - 60000, Math.max(start, next))));
    }
  };

  const hours = [0, 3, 6, 9, 12, 15, 18, 21];

  return (
    <section className="timeline" aria-label="The day's sky">
      <div className="timeline-bar">
        <button className={`chip ${live ? 'chip-on' : ''}`} onClick={onLive} aria-pressed={live}>
          <span className="live-dot" aria-hidden="true" />
          Live
        </button>
        <button className="chip" onClick={onTogglePlay} aria-pressed={playing} aria-label={playing ? 'Pause time-lapse' : 'Play the day as a time-lapse'}>
          {playing ? (
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="1" width="3" height="8" rx="1" fill="currentColor" /><rect x="6" y="1" width="3" height="8" rx="1" fill="currentColor" /></svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1.2v7.6a.6.6 0 0 0 .9.5l6.2-3.8a.6.6 0 0 0 0-1L2.9.7a.6.6 0 0 0-.9.5Z" fill="currentColor" /></svg>
          )}
          Day
        </button>
        <span className="timeline-hint">{live ? 'Drag to preview any moment' : 'Previewing · Esc returns to now'}</span>
        <span className="timeline-legend" aria-hidden="true">
          <i className="legend-day" /> Daylight
          <i className="legend-night" /> Ember
        </span>
      </div>

      <div
        ref={trackRef}
        className="timeline-track"
        role="slider"
        tabIndex={0}
        aria-label="Time of day"
        aria-valuemin={0}
        aria-valuemax={1440}
        aria-valuenow={Math.round(shownX * 1440)}
        aria-valuetext={formatClock(shown, timeZone)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKey}
      >
        <canvas ref={canvasRef} className="timeline-canvas" aria-hidden="true" />
        <svg className="timeline-curves" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={curves.day} className="curve-day" />
          <polyline points={curves.night} className="curve-night" />
        </svg>
        {markers.map((m) => (
          <span key={m.id} className="timeline-tick" style={{ left: `${m.x * 100}%` }} aria-hidden="true" />
        ))}
        {!live && nowX >= 0 && nowX <= 1 && <span className="timeline-now" style={{ left: `${nowX * 100}%` }} aria-hidden="true" />}
        <span className="timeline-head" style={{ left: `${shownX * 100}%` }} aria-hidden="true">
          <span className="timeline-head-label">{formatClock(shown, timeZone)}</span>
        </span>
      </div>

      <div className="timeline-hours" aria-hidden="true">
        {hours.map((h) => (
          <span key={h} style={{ left: `${pos(atLocalTime(day, `${h}:00`, timeZone)) * 100}%` }}>
            {String(h).padStart(2, '0')}
          </span>
        ))}
      </div>

      <ul className="timeline-markers" data-compact={compact || undefined} style={{ height: rows * 26 + 4 }}>
        {markers.map((m) => (
          <li key={m.id} className={`marker marker-${m.id}`} data-row={m.row} style={{ left: `${m.x * 100}%` }}>
            <span className="marker-label">{compact ? m.short : m.label}</span>
            <span className="marker-time">{formatClock(m.at, timeZone)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
