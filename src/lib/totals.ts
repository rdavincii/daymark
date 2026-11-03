import { addDays, addMonths, monthName, parts, startOfMonth, startOfWeek, type LocalDate, type Weekday } from './dates';

export type Period = 'week' | 'month';
export interface Bucket { start: LocalDate; label: string; count: number }

/** Completed-habit counts for the last `n` weeks or months (oldest first; the last bucket is the current, unfinished one). */
export function habitTotals(doneDates: Iterable<LocalDate>, period: Period, today: LocalDate, weekStart: Weekday, n = 12): Bucket[] {
  const first = period === 'week' ? startOfWeek(today, weekStart) : startOfMonth(today);
  const buckets: Bucket[] = Array.from({ length: n }, (_, i) => {
    const start = period === 'week' ? addDays(first, -7 * (n - 1 - i)) : addMonths(first, -(n - 1 - i));
    const p = parts(start);
    return { start, label: period === 'week' ? `${p.d} ${monthName(p.m)}` : monthName(p.m), count: 0 };
  });
  const byStart = new Map(buckets.map(b => [b.start, b]));
  for (const d of doneDates) {
    if (d > today) continue;
    const b = byStart.get(period === 'week' ? startOfWeek(d, weekStart) : startOfMonth(d));
    if (b) b.count++;
  }
  return buckets;
}
