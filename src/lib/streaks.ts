/**
 * Habit scheduling, streaks and completion rates. Pure functions - no database, no clock.
 *
 * Rules (also documented for users in the app):
 *  - A habit is only "scheduled" on days it applies to (daily, chosen weekdays) and on or
 *    after its start date. Weekly-target habits can be done on any day.
 *  - A weekday-only habit does NOT lose its streak over the weekend: unscheduled days are
 *    neutral.
 *  - Today never counts against you: if today is still open, the streak simply carries on
 *    from yesterday.
 *  - Future days are never failures.
 *  - A day you deliberately mark "skipped" is neutral: it keeps the streak alive but does
 *    not add to it. Rest is not punished.
 *  - Weekly-target habits count in weeks: a week "counts" when you reach the target. The
 *    week in progress never breaks a streak.
 */
import {
  addDays, compareDates, endOfWeek, rangeDays, startOfWeek, weekdayOf,
  type LocalDate, type Weekday,
} from './dates';
import type { CompletionStatus, FrequencyType } from '@/types/db';

export interface ScheduleHabit {
  frequency_type: FrequencyType;
  weekdays: number[];
  weekly_target: number | null;
  start_date: LocalDate;
}
export interface Completion { status: CompletionStatus; value?: number | null }
export type CompletionMap = ReadonlyMap<LocalDate, Completion>;

export type DayState =
  | 'done' | 'skipped' | 'progress'  // something was recorded
  | 'missed'                          // scheduled, past, nothing recorded
  | 'pending'                         // scheduled today, still open
  | 'upcoming'                        // scheduled in the future
  | 'off';                            // not scheduled (other weekday / before start)

export function isScheduled(h: ScheduleHabit, d: LocalDate): boolean {
  if (compareDates(d, h.start_date) < 0) return false;
  if (h.frequency_type === 'weekdays') return h.weekdays.includes(weekdayOf(d));
  return true; // daily and weekly_target: any day is allowed
}

export function dayState(h: ScheduleHabit, d: LocalDate, c: CompletionMap, today: LocalDate): DayState {
  const rec = c.get(d);
  if (rec) return rec.status;
  if (!isScheduled(h, d)) return 'off';
  const cmp = compareDates(d, today);
  if (cmp > 0) return 'upcoming';
  if (cmp === 0) return 'pending';
  // weekly-target habits have no fixed days, so an empty day is not "missed"
  return h.frequency_type === 'weekly_target' ? 'off' : 'missed';
}

function earliest(h: ScheduleHabit, c: CompletionMap): LocalDate {
  let e = h.start_date;
  for (const d of c.keys()) if (compareDates(d, e) < 0) e = d;
  return e;
}

export interface StreakResult {
  current: number;
  best: number;
  /** 'days' for daily/weekday habits, 'weeks' for weekly-target habits */
  unit: 'days' | 'weeks';
}

// ---------------------------------------------------------------------------
// Daily / weekday habits
// ---------------------------------------------------------------------------
function dayStreaks(h: ScheduleHabit, c: CompletionMap, today: LocalDate): StreakResult {
  const lower = earliest(h, c);
  if (compareDates(lower, today) > 0) return { current: 0, best: 0, unit: 'days' };

  // best: walk forward
  let run = 0, best = 0;
  for (const d of rangeDays(lower, today)) {
    const s = dayState(h, d, c, today);
    if (s === 'done') { run++; if (run > best) best = run; }
    else if (s === 'missed') run = 0;
    // skipped / progress / pending / off: neutral
  }

  // current: walk backward from today
  let current = 0;
  for (let d = today; compareDates(d, lower) >= 0; d = addDays(d, -1)) {
    const s = dayState(h, d, c, today);
    if (s === 'done') current++;
    else if (s === 'missed') break;
    else if (s === 'progress' && d !== today) break; // logged some but never finished that day
    // pending / skipped / off / progress-today: neutral
  }
  return { current, best: Math.max(best, current), unit: 'days' };
}

// ---------------------------------------------------------------------------
// Weekly-target habits
// ---------------------------------------------------------------------------
export function doneInWeek(c: CompletionMap, weekStartDate: LocalDate): number {
  let n = 0;
  for (let i = 0; i < 7; i++) if (c.get(addDays(weekStartDate, i))?.status === 'done') n++;
  return n;
}

function weekStreaks(h: ScheduleHabit, c: CompletionMap, today: LocalDate, weekStart: Weekday): StreakResult {
  const target = h.weekly_target ?? 1;
  const first = startOfWeek(earliest(h, c), weekStart);
  const thisWeek = startOfWeek(today, weekStart);
  const startWeek = startOfWeek(h.start_date, weekStart);

  const met = (w: LocalDate) => doneInWeek(c, w) >= target;
  // Is week w a "break"? Only a finished week that missed the target, after the first week.
  const isBreak = (w: LocalDate) => w !== thisWeek && w !== startWeek && !met(w);

  let run = 0, best = 0;
  for (let w = first; compareDates(w, thisWeek) <= 0; w = addDays(w, 7)) {
    if (met(w)) { run++; if (run > best) best = run; }
    else if (isBreak(w)) run = 0;
  }

  let current = 0;
  for (let w = thisWeek; compareDates(w, first) >= 0; w = addDays(w, -7)) {
    if (met(w)) current++;
    else if (isBreak(w)) break;
  }
  return { current, best: Math.max(best, current), unit: 'weeks' };
}

export function streaks(h: ScheduleHabit, c: CompletionMap, today: LocalDate, weekStart: Weekday = 1): StreakResult {
  return h.frequency_type === 'weekly_target' ? weekStreaks(h, c, today, weekStart) : dayStreaks(h, c, today);
}

// ---------------------------------------------------------------------------
// Completion rates over a range
// ---------------------------------------------------------------------------
export interface RangeStats {
  scheduled: number; // opportunities that have already come up (skips excluded)
  done: number;
  skipped: number;
  rate: number | null; // 0..1, or null when nothing was scheduled (never show a fake 0%)
}

/**
 * Daily/weekday habits: each scheduled day up to `today` is one opportunity.
 * Weekly-target habits: each WEEK that has finished (or that already reached its target)
 * inside the range is `target` opportunities; the week in progress is left out until met.
 */
export function rangeStats(
  h: ScheduleHabit, c: CompletionMap, from: LocalDate, to: LocalDate, today: LocalDate, weekStart: Weekday = 1,
): RangeStats {
  const end = compareDates(to, today) > 0 ? today : to;
  let scheduled = 0, done = 0, skipped = 0;

  if (h.frequency_type === 'weekly_target') {
    const target = h.weekly_target ?? 1;
    const thisWeek = startOfWeek(today, weekStart);
    for (let w = startOfWeek(from, weekStart); compareDates(w, end) <= 0; w = addDays(w, 7)) {
      const wEnd = endOfWeek(w, weekStart);
      if (compareDates(wEnd, h.start_date) < 0) continue;      // week before the habit existed
      if (compareDates(w, from) < 0 || compareDates(wEnd, end) > 0) {
        if (w !== thisWeek) continue;                          // week only partly inside the range
      }
      const n = Math.min(doneInWeek(c, w), target);
      const finished = compareDates(wEnd, today) < 0;
      if (finished || n >= target) { scheduled += target; done += n; }
    }
  } else {
    for (const d of rangeDays(from, end)) {
      const s = dayState(h, d, c, today);
      if (s === 'done') { scheduled++; done++; }
      else if (s === 'skipped') skipped++;
      else if (s === 'missed' || s === 'progress') scheduled++;
      else if (s === 'pending') { /* today is still open: not counted either way */ }
    }
  }
  return { scheduled, done, skipped, rate: scheduled > 0 ? done / scheduled : null };
}

export function addStats(a: RangeStats, b: RangeStats): RangeStats {
  const scheduled = a.scheduled + b.scheduled, done = a.done + b.done;
  return { scheduled, done, skipped: a.skipped + b.skipped, rate: scheduled > 0 ? done / scheduled : null };
}

/** Streak of consecutive days that have at least one entry (gratitude / journal). Today open = neutral. */
export function entryStreak(dates: ReadonlySet<LocalDate>, today: LocalDate): { current: number; best: number } {
  let current = 0;
  for (let d = dates.has(today) ? today : addDays(today, -1); dates.has(d); d = addDays(d, -1)) current++;
  const sorted = [...dates].sort();
  let best = 0, run = 0, prev: LocalDate | null = null;
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }
  return { current, best: Math.max(best, current) };
}
