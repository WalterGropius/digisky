import { useState } from 'react';
import { addMinutes, formatClock, formatDate, type SkyState } from '../engine/index';

interface Props {
  state: SkyState;
}

/** A small, ordinary piece of app UI — styled only with the sky tokens. */
export function PreviewCard({ state }: Props) {
  const { events, schedule } = state.context;
  const tz = state.timeZone;
  const walk = events.sunset ? addMinutes(events.sunset, -50) : addMinutes(events.solarNoon, 120);
  // The walk has no time of its own: it follows the sun of the day shown.
  const [tasks, setTasks] = useState<{ id: number; title: string; time: string | null; done: boolean }[]>([
    { id: 1, title: 'Morning pages', time: '07:30', done: true },
    { id: 2, title: 'Design review', time: '11:00', done: false },
    { id: 3, title: 'Walk before sunset', time: null, done: false },
  ]);
  const [focus, setFocus] = useState(true);
  const [draft, setDraft] = useState('');

  const add = () => {
    const title = draft.trim();
    if (!title) return;
    setTasks((t) => [...t, { id: Date.now(), title, time: formatClock(state.date, tz), done: false }]);
    setDraft('');
  };

  return (
    <article className="card preview" aria-label="Example interface in world mode">
      <header className="preview-head">
        <div>
          <p className="eyebrow">Your app, in world mode</p>
          <h2 className="preview-title">Today</h2>
          <p className="muted small">{formatDate(state.date, tz, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
        </div>
        <label className="switch">
          <input type="checkbox" checked={focus} onChange={(e) => setFocus(e.target.checked)} />
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
          <span className="small">Focus</span>
        </label>
      </header>

      <ul className="tasks">
        {tasks.map((t) => (
          <li key={t.id} className={t.done ? 'task done' : 'task'}>
            <label>
              <input
                type="checkbox"
                checked={t.done}
                onChange={() => setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}
              />
              <span className="check" aria-hidden="true" />
              <span className="task-title">{t.title}</span>
            </label>
            <span className="task-time">{t.time ?? formatClock(walk, tz)}</span>
          </li>
        ))}
      </ul>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className="field" placeholder="Add a task…" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="New task" />
        <button className="button" type="submit">
          Add
        </button>
      </form>

      <footer className="preview-foot small muted">
        Wind-down {formatClock(schedule.windDown, tz)} · night mode {formatClock(schedule.nightMode, tz)} · sleep{' '}
        {formatClock(schedule.sleep, tz)}
      </footer>
    </article>
  );
}
