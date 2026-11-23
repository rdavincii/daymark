import { addDays, startOfWeek, weekdayOf, type LocalDate, type Weekday } from '@/lib/dates';
import type { SessionData } from './analysis';
import type { RoutineDay } from './catalog';

/** Training weekdays (0 = Sunday) suggested for a number of days a week, spread so rest days fall between sessions. */
const SUGGESTED: Record<number, number[]> = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };
export const suggestedWeekdays = (n: number) => SUGGESTED[n] ?? SUGGESTED[3]!;

/** Read the saved days defensively (profile JSON is only size-checked). `saved` is false until the person has chosen. */
export function parseWeekdays(raw: unknown, planDays: number): { weekdays: number[]; saved: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const days = Array.isArray(r.weekdays) ? [...new Set(r.weekdays.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b) : [];
  return days.length ? { weekdays: days, saved: true } : { weekdays: suggestedWeekdays(planDays), saved: false };
}

export interface WeekSlot {
  date: LocalDate; weekday: Weekday; isToday: boolean;
  kind: 'train' | 'rest';
  /** The routine day planned (or, for a finished workout, what was done). */
  label: string | null;
  done: boolean;
  /** A planned training day in the past with nothing logged. */
  missed: boolean;
}

/** Index in the routine of the day to do next: the one after the latest logged routine day. */
function nextIndex(sessions: readonly SessionData[], days: readonly RoutineDay[], today: LocalDate): number {
  const last = [...sessions].filter(s => s.local_date <= today && s.day_key && days.some(d => d.key === s.day_key))
    .sort((a, b) => a.local_date.localeCompare(b.local_date) || a.id.localeCompare(b.id)).pop();
  return last ? (days.findIndex(d => d.key === last.day_key) + 1) % days.length : 0;
}

/** The week laid out on the chosen training days: what is done, what is planned for each remaining training day, and the rest days. */
export function weekPlan(sessions: readonly SessionData[], days: readonly RoutineDay[], weekdays: readonly number[], today: LocalDate, weekStart: Weekday = 1): WeekSlot[] {
  const start = startOfWeek(today, weekStart);
  let idx = nextIndex(sessions, days, today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i), weekday = weekdayOf(date);
    const finished = sessions.filter(s => s.local_date === date && s.finished);
    const train = weekdays.includes(weekday);
    const base = { date, weekday, isToday: date === today };
    if (finished.length) return { ...base, kind: train ? 'train' as const : 'rest' as const, label: finished[0]!.title, done: true, missed: false };
    if (!train) return { ...base, kind: 'rest' as const, label: null, done: false, missed: false };
    if (date < today) return { ...base, kind: 'train' as const, label: null, done: false, missed: true };
    const day = days.length ? days[idx % days.length]! : null;
    if (day) idx++;
    return { ...base, kind: 'train' as const, label: day?.name ?? null, done: false, missed: false };
  });
}

/** Today is a rest day when the person has chosen their days and today is not one of them. */
export const isRestDay = (weekdays: readonly number[], saved: boolean, today: LocalDate) => saved && !weekdays.includes(weekdayOf(today));

/** The next training date after today, and the routine day planned for it. */
export function nextTraining(sessions: readonly SessionData[], days: readonly RoutineDay[], weekdays: readonly number[], today: LocalDate): { date: LocalDate; label: string | null } | null {
  for (let i = 1; i <= 7; i++) {
    const date = addDays(today, i);
    if (weekdays.includes(weekdayOf(date))) {
      const idx = nextIndex(sessions, days, today);
      return { date, label: days.length ? days[idx]!.name : null };
    }
  }
  return null;
}
