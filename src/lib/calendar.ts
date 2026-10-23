import { addDays, endOfMonth, startOfMonth, startOfWeek, type LocalDate, type Weekday } from './dates';

export interface GridDay { date: LocalDate; inMonth: boolean }

/** Weeks (rows of 7) covering the month containing `anchor`, padded with neighbouring days. */
export function monthGrid(anchor: LocalDate, weekStart: Weekday): GridDay[][] {
  const first = startOfMonth(anchor), last = endOfMonth(anchor);
  const weeks: GridDay[][] = [];
  for (let w = startOfWeek(first, weekStart); w <= last; w = addDays(w, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const date = addDays(w, i);
      return { date, inMonth: date >= first && date <= last };
    }));
  }
  return weeks;
}

/** Short weekday labels starting from `weekStart` (e.g. Mon..Sun). */
export function weekdayLabels(weekStart: Weekday): string[] {
  const names = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  return Array.from({ length: 7 }, (_, i) => names[(weekStart + i) % 7]!);
}
export function weekdayLabelsLong(weekStart: Weekday): string[] {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return Array.from({ length: 7 }, (_, i) => names[(weekStart + i) % 7]!);
}
