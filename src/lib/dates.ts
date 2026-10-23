/**
 * Calendar-date helpers.
 *
 * A "LocalDate" is a plain 'YYYY-MM-DD' string meaning "that calendar day, wherever you
 * are". We never store habit/journal dates as timestamps, so travelling or changing
 * device time zone can never move an entry to a different day.
 *
 * All arithmetic is done on whole days since 1970-01-01 (UTC), which has no DST, so
 * adding days is always exact.
 */
export type LocalDate = string; // 'YYYY-MM-DD'
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_DAY = 86_400_000;

export function isLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

export function toDayNumber(d: LocalDate): number {
  const m = DATE_RE.exec(d);
  if (!m) throw new Error(`Invalid date: ${d}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_DAY;
}

export function fromDayNumber(n: number): LocalDate {
  return new Date(n * MS_DAY).toISOString().slice(0, 10);
}

export function makeDate(y: number, m: number, d: number): LocalDate {
  return fromDayNumber(Date.UTC(y, m - 1, d) / MS_DAY);
}

export function addDays(d: LocalDate, n: number): LocalDate {
  return fromDayNumber(toDayNumber(d) + n);
}

export function diffDays(a: LocalDate, b: LocalDate): number {
  return toDayNumber(a) - toDayNumber(b); // a - b
}

export function weekdayOf(d: LocalDate): Weekday {
  return (((toDayNumber(d) + 4) % 7 + 7) % 7) as Weekday; // 1970-01-01 was a Thursday (4)
}

export function parts(d: LocalDate): { y: number; m: number; d: number } {
  const m = DATE_RE.exec(d);
  if (!m) throw new Error(`Invalid date: ${d}`);
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Add whole months, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: LocalDate, n: number): LocalDate {
  const { y, m, d: day } = parts(d);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return makeDate(ny, nm, Math.min(day, daysInMonth(ny, nm)));
}

/** First day of the week containing `d`. weekStart: 0 Sun, 1 Mon, 6 Sat. */
export function startOfWeek(d: LocalDate, weekStart: Weekday = 1): LocalDate {
  const back = (weekdayOf(d) - weekStart + 7) % 7;
  return addDays(d, -back);
}

export function endOfWeek(d: LocalDate, weekStart: Weekday = 1): LocalDate {
  return addDays(startOfWeek(d, weekStart), 6);
}

export function startOfMonth(d: LocalDate): LocalDate {
  const { y, m } = parts(d);
  return makeDate(y, m, 1);
}

export function endOfMonth(d: LocalDate): LocalDate {
  const { y, m } = parts(d);
  return makeDate(y, m, daysInMonth(y, m));
}

export function rangeDays(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let n = toDayNumber(from); n <= toDayNumber(to); n++) out.push(fromDayNumber(n));
  return out;
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0; // ISO strings sort chronologically
}

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function zonedParts(now: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(now)) o[p.type] = p.value;
  return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour) % 24, min: Number(o.minute) };
}

/** The calendar date it currently is in `tz`. */
export function todayIn(tz: string, now: Date = new Date()): LocalDate {
  const p = zonedParts(now, isValidTimeZone(tz) ? tz : 'UTC');
  return makeDate(p.y, p.m, p.d);
}

/** Minutes since local midnight in `tz`. */
export function minutesNowIn(tz: string, now: Date = new Date()): number {
  const p = zonedParts(now, isValidTimeZone(tz) ? tz : 'UTC');
  return p.h * 60 + p.min;
}

// ---------------------------------------------------------------------------
// "HH:MM" / "HH:MM:SS" floating times (no time zone)
// ---------------------------------------------------------------------------
export type LocalTime = string;

export function timeToMinutes(t: LocalTime): number {
  const [h, m] = t.split(':');
  return Number(h) * 60 + Number(m ?? 0);
}

export function minutesToTime(min: number): LocalTime {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Postgres returns 'HH:MM:SS'; the UI works in 'HH:MM'. */
export function trimTime(t: string | null | undefined): LocalTime | null {
  return t ? t.slice(0, 5) : null;
}

// ---------------------------------------------------------------------------
// Display formatting
// ---------------------------------------------------------------------------
export type DateFormatPref = 'auto' | 'dmy' | 'mdy' | 'ymd';
export type TimeFormatPref = 'auto' | '12h' | '24h';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const monthName = (m: number, long = false) => (long ? MONTHS_LONG : MONTHS)[m - 1] ?? '';
export const weekdayName = (w: number, long = false) => (long ? DAYS_LONG : DAYS)[w] ?? '';

/** e.g. "Thu, 22 Oct" (dmy/auto), "Thu, Oct 22" (mdy), "2026-10-22" (ymd). */
export function formatDate(d: LocalDate, pref: DateFormatPref = 'auto', opts: { year?: boolean; long?: boolean } = {}): string {
  const { y, m, d: day } = parts(d);
  const wd = weekdayName(weekdayOf(d), opts.long);
  const mon = monthName(m, opts.long);
  if (pref === 'ymd') return d;
  const yr = opts.year ? ` ${y}` : '';
  if (pref === 'mdy') return `${wd}, ${mon} ${day}${opts.year ? `, ${y}` : ''}`;
  return `${wd}, ${day} ${mon}${yr}`;
}

export function formatTime(t: LocalTime, pref: TimeFormatPref = 'auto'): string {
  const min = timeToMinutes(t);
  const h = Math.floor(min / 60), m = min % 60;
  const use12 = pref === '12h' || (pref === 'auto' && prefers12h());
  if (!use12) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function prefers12h(): boolean {
  try {
    return Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle?.startsWith('h12') ?? false;
  } catch {
    return false;
  }
}

/** "Today", "Tomorrow", "Yesterday" or a formatted date. */
export function relativeDay(d: LocalDate, today: LocalDate, pref: DateFormatPref = 'auto'): string {
  const diff = diffDays(d, today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return formatDate(d, pref, { year: parts(d).y !== parts(today).y });
}

export function greetingFor(minutes: number): string {
  if (minutes < 5 * 60) return 'Still up';
  if (minutes < 12 * 60) return 'Good morning';
  if (minutes < 17 * 60) return 'Good afternoon';
  if (minutes < 22 * 60) return 'Good evening';
  return 'Good night';
}
