// Time-zone helpers built on Intl only (no dependencies), usable in the
// browser, Node and edge runtimes. All sky maths runs in UTC; these helpers
// translate between instants and wall-clock time at the observed location.

const formatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function isValidTimeZone(timeZone: string | undefined | null): timeZone is string {
  if (!timeZone) return false;
  try {
    partsFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const out: Record<string, number> = {};
  for (const p of partsFormatter(timeZone).formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
    second: out.second,
  };
}

/** Offset of the zone from UTC at the given instant, in minutes (east positive). */
export function tzOffsetMinutes(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** The instant at which the wall clock in `timeZone` shows the given time. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wall - tzOffsetMinutes(new Date(wall), timeZone) * 60000;
  // Second pass settles DST edges.
  guess = wall - tzOffsetMinutes(new Date(guess), timeZone) * 60000;
  return new Date(guess);
}

export interface LocalDay {
  year: number;
  month: number;
  day: number;
  /** Instant of local midnight that starts the day. */
  start: Date;
  /** Instant of the following local midnight. */
  end: Date;
  key: string;
}

const lastDay = new Map<string, LocalDay>();

export function localDay(date: Date, timeZone: string): LocalDay {
  // Callers walk through a day in small steps, and Intl is slow: reuse the
  // last day seen in the zone while the instant is still inside it.
  const last = lastDay.get(timeZone);
  if (last && date >= last.start && date < last.end) return last;
  const p = zonedParts(date, timeZone);
  const day = localDayFromParts(p.year, p.month, p.day, timeZone);
  lastDay.set(timeZone, day);
  return day;
}

export function localDayFromParts(year: number, month: number, day: number, timeZone: string): LocalDay {
  const start = zonedTimeToUtc(year, month, day, 0, 0, timeZone);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone);
  return { year, month, day, start, end, key: `${year}-${month}-${day}@${timeZone}` };
}

/** Wall-clock "HH:MM" on a local day → instant. */
export function atLocalTime(day: LocalDay, hhmm: string, timeZone: string): Date {
  const { h, m } = parseHHMM(hhmm);
  return zonedTimeToUtc(day.year, day.month, day.day, h, m, timeZone);
}

export function parseHHMM(hhmm: string): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return { h: 21, m: 0 };
  return { h: Math.min(23, Number(match[1])), m: Math.min(59, Number(match[2])) };
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatClock(date: Date | null | undefined, timeZone: string): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  let f = timeFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    timeFormatters.set(timeZone, f);
  }
  return f.format(date);
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatDate(date: Date, timeZone: string, opts: Intl.DateTimeFormatOptions = {}): string {
  const key = `${timeZone}|${JSON.stringify(opts)}`;
  let f = dateFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', ...opts });
    dateFormatters.set(key, f);
  }
  return f.format(date);
}

export function minutesBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 60000;
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60000);
}
