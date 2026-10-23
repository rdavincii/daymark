import { describe, it, expect } from 'vitest';
import { streaks, rangeStats, dayState, isScheduled, entryStreak, type ScheduleHabit, type Completion } from '@/lib/streaks';
import { addDays, rangeDays, type LocalDate } from '@/lib/dates';

// 2026-10-22 is a Thursday.
const TODAY = '2026-10-22';
const daily = (start = '2026-09-01'): ScheduleHabit => ({ frequency_type: 'daily', weekdays: [], weekly_target: null, start_date: start });
const weekdaysOnly = (start = '2026-09-01'): ScheduleHabit => ({ frequency_type: 'weekdays', weekdays: [1, 2, 3, 4, 5], weekly_target: null, start_date: start });
const weekly = (target: number, start = '2026-09-01'): ScheduleHabit => ({ frequency_type: 'weekly_target', weekdays: [], weekly_target: target, start_date: start });

function map(done: LocalDate[], skipped: LocalDate[] = [], progress: LocalDate[] = []) {
  const m = new Map<LocalDate, Completion>();
  for (const d of done) m.set(d, { status: 'done' });
  for (const d of skipped) m.set(d, { status: 'skipped' });
  for (const d of progress) m.set(d, { status: 'progress', value: 1 });
  return m;
}

describe('daily habit streaks', () => {
  it('counts consecutive days including today', () => {
    const c = map(['2026-10-20', '2026-10-21', '2026-10-22']);
    expect(streaks(daily('2026-10-01'), c, TODAY)).toMatchObject({ current: 3, unit: 'days' });
  });
  it("does not break the streak when today is still open", () => {
    const c = map(['2026-10-19', '2026-10-20', '2026-10-21']);
    expect(streaks(daily('2026-10-01'), c, TODAY).current).toBe(3);
  });
  it('breaks when a past scheduled day was missed', () => {
    const c = map(['2026-10-19', '2026-10-21', '2026-10-22']); // missed the 20th
    const s = streaks(daily('2026-10-01'), c, TODAY);
    expect(s.current).toBe(2);
    expect(s.best).toBe(2);
  });
  it('tracks the best streak separately from the current one', () => {
    const c = map([...rangeDays('2026-10-01', '2026-10-10'), '2026-10-21', '2026-10-22']);
    const s = streaks(daily('2026-10-01'), c, TODAY);
    expect(s.best).toBe(10);
    expect(s.current).toBe(2);
  });
  it('a brand-new habit with nothing logged has no streak', () => {
    expect(streaks(daily('2026-10-22'), map([]), TODAY)).toMatchObject({ current: 0, best: 0 });
  });
  it('a habit starting in the future has no streak and no failures', () => {
    const h = daily('2026-10-30');
    expect(streaks(h, map([]), TODAY)).toMatchObject({ current: 0, best: 0 });
    expect(rangeStats(h, map([]), '2026-10-01', '2026-10-31', TODAY).scheduled).toBe(0);
  });
  it('does not count days before the start date as missed', () => {
    const c = map(['2026-10-21', '2026-10-22']);
    expect(streaks(daily('2026-10-21'), c, TODAY).current).toBe(2);
  });
  it('a skipped day keeps the streak alive without adding to it', () => {
    const c = map(['2026-10-19', '2026-10-21', '2026-10-22'], ['2026-10-20']);
    const s = streaks(daily('2026-10-01'), c, TODAY);
    expect(s.current).toBe(3);
    expect(s.best).toBe(3);
  });
  it('partial progress on a past day does not count and breaks the streak', () => {
    const c = map(['2026-10-20', '2026-10-22'], [], ['2026-10-21']);
    expect(streaks(daily('2026-10-01'), c, TODAY).current).toBe(1);
  });
  it('partial progress today does not break the streak', () => {
    const c = map(['2026-10-20', '2026-10-21'], [], ['2026-10-22']);
    expect(streaks(daily('2026-10-01'), c, TODAY).current).toBe(2);
  });
  it('undoing today removes only today from the streak', () => {
    const before = map(['2026-10-20', '2026-10-21', '2026-10-22']);
    const after = map(['2026-10-20', '2026-10-21']);
    expect(streaks(daily('2026-10-01'), before, TODAY).current).toBe(3);
    expect(streaks(daily('2026-10-01'), after, TODAY).current).toBe(2);
  });
  it('keeps historical completions made before the start date', () => {
    const c = map(['2026-10-20', '2026-10-21', '2026-10-22']);
    expect(streaks(daily('2026-10-22'), c, TODAY).current).toBe(3);
  });
});

describe('weekday-only habits (Mon-Fri)', () => {
  it('does not lose the streak over the weekend', () => {
    // Thu 15, Fri 16 done; Sat/Sun unscheduled; Mon 19, Tue 20, Wed 21 done; today Thu 22 open
    const c = map(['2026-10-15', '2026-10-16', '2026-10-19', '2026-10-20', '2026-10-21']);
    expect(streaks(weekdaysOnly(), c, TODAY).current).toBe(5);
  });
  it('checked on a Sunday after a perfect week keeps the streak', () => {
    const c = map(['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23']);
    expect(streaks(weekdaysOnly('2026-10-19'), c, '2026-10-25').current).toBe(5);
  });
  it('a missed weekday does break it', () => {
    const c = map(['2026-10-19', '2026-10-21', '2026-10-22']); // missed Tue 20
    expect(streaks(weekdaysOnly(), c, TODAY).current).toBe(2);
  });
  it('weekend days are "off" and weekdays are scheduled', () => {
    const h = weekdaysOnly();
    expect(isScheduled(h, '2026-10-24')).toBe(false); // Saturday
    expect(isScheduled(h, '2026-10-26')).toBe(true);  // Monday
    expect(dayState(h, '2026-10-24', new Map(), TODAY)).toBe('off');
    expect(dayState(h, '2026-10-26', new Map(), TODAY)).toBe('upcoming');
    expect(dayState(h, '2026-10-21', new Map(), TODAY)).toBe('missed');
    expect(dayState(h, TODAY, new Map(), TODAY)).toBe('pending');
  });
  it('a completion on an unscheduled weekend day is kept and counts as bonus', () => {
    const c = map(['2026-10-16', '2026-10-17', '2026-10-19']);
    expect(streaks(weekdaysOnly('2026-10-15'), c, '2026-10-19').current).toBe(3);
  });
});

describe('weekly-target habits', () => {
  // Weeks start Monday. This week: Mon 19 - Sun 25.
  it('counts consecutive weeks that hit the target', () => {
    const c = map(['2026-10-05', '2026-10-07', '2026-10-12', '2026-10-14', '2026-10-19', '2026-10-21']);
    expect(streaks(weekly(2), c, TODAY, 1)).toMatchObject({ current: 3, best: 3, unit: 'weeks' });
  });
  it('the week in progress never breaks the streak', () => {
    const c = map(['2026-10-05', '2026-10-07', '2026-10-12', '2026-10-14', '2026-10-19']); // 1 of 2 so far this week
    expect(streaks(weekly(2), c, TODAY, 1).current).toBe(2);
  });
  it('a finished week below target does break it', () => {
    const c = map(['2026-10-05', '2026-10-07', '2026-10-12', '2026-10-19', '2026-10-21']); // week of the 12th only 1
    expect(streaks(weekly(2), c, TODAY, 1).current).toBe(1);
  });
  it('respects the configured week start', () => {
    // Sunday-start: Sun 18 - Sat 24. Done Sun 18 and Wed 21 -> 2 in the same week.
    const c = map(['2026-10-18', '2026-10-21']);
    expect(streaks(weekly(2, '2026-10-01'), c, TODAY, 0).current).toBe(1);
    // Monday-start: the same two dates fall in different weeks (Sun 18 belongs to the week of the 12th).
    expect(streaks(weekly(2, '2026-10-01'), c, TODAY, 1).current).toBe(0);
  });
  it('empty days are not "missed" for weekly habits', () => {
    expect(dayState(weekly(3), '2026-10-20', new Map(), TODAY)).toBe('off');
  });
});

describe('completion rates', () => {
  it('daily: counts scheduled days that have happened, never future days', () => {
    // Mon 19 - Sun 25, today Thu 22: opportunities = Mon, Tue, Wed (Thu is open)
    const c = map(['2026-10-19', '2026-10-21']);
    const r = rangeStats(daily('2026-10-01'), c, '2026-10-19', '2026-10-25', TODAY);
    expect(r).toMatchObject({ scheduled: 3, done: 2, skipped: 0 });
    expect(r.rate).toBeCloseTo(2 / 3);
  });
  it("today counts once it is completed but not while it is open", () => {
    const open = rangeStats(daily('2026-10-01'), map(['2026-10-21']), '2026-10-21', '2026-10-22', TODAY);
    expect(open).toMatchObject({ scheduled: 1, done: 1 });
    const closed = rangeStats(daily('2026-10-01'), map(['2026-10-21', '2026-10-22']), '2026-10-21', '2026-10-22', TODAY);
    expect(closed).toMatchObject({ scheduled: 2, done: 2 });
  });
  it('skipped days are excluded from the denominator', () => {
    const c = map(['2026-10-19', '2026-10-21'], ['2026-10-20']);
    const r = rangeStats(daily('2026-10-01'), c, '2026-10-19', '2026-10-21', TODAY);
    expect(r).toMatchObject({ scheduled: 2, done: 2, skipped: 1, rate: 1 });
  });
  it('weekday habit ignores weekends in the denominator', () => {
    const c = map(['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23']);
    const r = rangeStats(weekdaysOnly('2026-10-01'), c, '2026-10-19', '2026-10-25', '2026-10-25');
    expect(r).toMatchObject({ scheduled: 5, done: 5, rate: 1 });
  });
  it('returns a null rate (not 0%) when nothing was scheduled', () => {
    expect(rangeStats(daily('2026-11-01'), new Map(), '2026-10-01', '2026-10-31', TODAY).rate).toBeNull();
  });
  it('weekly-target: a finished week counts target opportunities; the open week waits', () => {
    // target 3. Week of 12th: 2 done (finished) -> 2/3. Current week: 1 done (open) -> excluded.
    const c = map(['2026-10-12', '2026-10-14', '2026-10-19']);
    const r = rangeStats(weekly(3, '2026-10-01'), c, '2026-10-12', '2026-10-25', TODAY, 1);
    expect(r).toMatchObject({ scheduled: 3, done: 2 });
  });
  it('weekly-target: the open week is counted once the target is already met', () => {
    const c = map(['2026-10-19', '2026-10-20', '2026-10-21']);
    const r = rangeStats(weekly(3, '2026-10-01'), c, '2026-10-19', '2026-10-25', TODAY, 1);
    expect(r).toMatchObject({ scheduled: 3, done: 3, rate: 1 });
  });
  it('weekly-target: extra completions beyond the target do not inflate the rate', () => {
    const c = map(['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']);
    const r = rangeStats(weekly(3, '2026-10-01'), c, '2026-10-12', '2026-10-18', TODAY, 1);
    expect(r).toMatchObject({ scheduled: 3, done: 3 });
  });
});

describe('entry streaks (gratitude / journal)', () => {
  it('counts back from today, or from yesterday when today is still empty', () => {
    expect(entryStreak(new Set(['2026-10-20', '2026-10-21', '2026-10-22']), TODAY).current).toBe(3);
    expect(entryStreak(new Set(['2026-10-20', '2026-10-21']), TODAY).current).toBe(2);
    expect(entryStreak(new Set(['2026-10-19']), TODAY).current).toBe(0);
  });
  it('finds the best run', () => {
    const dates = new Set([...rangeDays('2026-10-01', '2026-10-06'), '2026-10-22']);
    expect(entryStreak(dates, TODAY)).toEqual({ current: 1, best: 6 });
  });
  it('handles an empty set', () => {
    expect(entryStreak(new Set(), TODAY)).toEqual({ current: 0, best: 0 });
  });
  it('is stable across a month boundary', () => {
    const dates = new Set(['2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
    expect(entryStreak(dates, '2026-10-02').current).toBe(4);
    expect(addDays('2026-09-30', 1)).toBe('2026-10-01');
  });
});
