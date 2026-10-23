import { useMemo } from 'react';
import { useRows } from '@/data/DataProvider';
import { addDays, startOfWeek, type LocalDate, type Weekday } from '@/lib/dates';
import { dayState, doneInWeek, isScheduled, streaks, type Completion, type CompletionMap, type DayState, type StreakResult } from '@/lib/streaks';
import type { Habit } from '@/types/db';

export type HabitCompletionMap = Map<LocalDate, Completion & { id: string }>;

export interface HabitData {
  active: Habit[];
  archived: Habit[];
  byHabit: Map<string, HabitCompletionMap>;
  mapFor(id: string): HabitCompletionMap;
}

const EMPTY: HabitCompletionMap = new Map();

/** Habits split into active/archived plus a completion lookup per habit. Re-computed only when data changes. */
export function useHabitData(): HabitData {
  const habits = useRows('habits');
  const comps = useRows('habit_completions');
  return useMemo(() => {
    const byHabit = new Map<string, HabitCompletionMap>();
    for (const c of comps) {
      let m = byHabit.get(c.habit_id);
      if (!m) byHabit.set(c.habit_id, (m = new Map()));
      m.set(c.local_date, { id: c.id, status: c.status, value: c.value });
    }
    const sorted = [...habits].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    return {
      active: sorted.filter(h => !h.archived_at),
      archived: sorted.filter(h => h.archived_at),
      byHabit,
      mapFor: id => byHabit.get(id) ?? EMPTY,
    };
  }, [habits, comps]);
}

export interface HabitToday {
  state: DayState;
  completion?: Completion;
  /** For weekly-target habits: completions so far this week */
  weekDone?: number;
  /** Numeric habits: logged value */
  value?: number | null;
}

export function habitToday(h: Habit, map: CompletionMap, date: LocalDate, today: LocalDate, weekStart: Weekday): HabitToday {
  const state = dayState(h, date, map, today);
  const completion = map.get(date);
  return {
    state, completion, value: completion?.value ?? null,
    weekDone: h.frequency_type === 'weekly_target' ? doneInWeek(map, startOfWeek(date, weekStart)) : undefined,
  };
}

export function habitStreak(h: Habit, map: CompletionMap, today: LocalDate, weekStart: Weekday): StreakResult {
  return streaks(h, map, today, weekStart);
}

/** The 7 days of the current week (or the 7 days ending today) with their states. */
export function weekStates(h: Habit, map: CompletionMap, today: LocalDate, weekStart: Weekday): { date: LocalDate; state: DayState }[] {
  const start = startOfWeek(today, weekStart);
  return Array.from({ length: 7 }, (_, i) => { const date = addDays(start, i); return { date, state: dayState(h, date, map, today) }; });
}

/** Habits that apply today (excludes weekly-target habits, which have no fixed days, and archived ones). */
export function scheduledOn(habits: Habit[], date: LocalDate): Habit[] {
  return habits.filter(h => h.frequency_type !== 'weekly_target' && isScheduled(h, date));
}

export const STATE_LABEL: Record<DayState, string> = {
  done: 'done', skipped: 'skipped', progress: 'partly done', missed: 'not done', pending: 'still open', upcoming: 'upcoming', off: 'not scheduled',
};

export function describeSchedule(h: Habit): string {
  if (h.frequency_type === 'daily') return 'Every day';
  if (h.frequency_type === 'weekly_target') return `${h.weekly_target} ${h.weekly_target === 1 ? 'time' : 'times'} a week`;
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const d = [...h.weekdays].sort();
  if (d.join() === '1,2,3,4,5') return 'Weekdays';
  if (d.join() === '0,6') return 'Weekends';
  return d.map(x => names[x]).join(', ');
}
