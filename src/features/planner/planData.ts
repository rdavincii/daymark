import { useMemo } from 'react';
import { useRows } from '@/data/DataProvider';
import { timeToMinutes, type LocalDate } from '@/lib/dates';
import type { Plan, PlanKind } from '@/types/db';

export const KINDS: { value: PlanKind; label: string }[] = [
  { value: 'task', label: 'Task' }, { value: 'appointment', label: 'Appointment' }, { value: 'event', label: 'Event' },
  { value: 'goal', label: 'Goal' }, { value: 'deadline', label: 'Deadline' }, { value: 'reminder', label: 'Reminder' }, { value: 'note', label: 'Note' },
];
export const kindLabel = (k: string) => KINDS.find(x => x.value === k)?.label ?? 'Task';
export const PRIORITY_LABEL = ['No priority', 'Low', 'Medium', 'High'] as const;
export const RECURRENCE_LABEL = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week', monthly: 'Every month' } as const;

/** All-day first, then by start time, then higher priority, then creation order. */
export function comparePlans(a: Plan, b: Plan): number {
  if (a.plan_date !== b.plan_date) return a.plan_date < b.plan_date ? -1 : 1;
  if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
  const ta = a.start_time ? timeToMinutes(a.start_time) : 24 * 60, tb = b.start_time ? timeToMinutes(b.start_time) : 24 * 60;
  if (ta !== tb) return ta - tb;
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.created_at.localeCompare(b.created_at);
}

export function usePlans(category: string | null = null) {
  const rows = useRows('plans');
  return useMemo(() => {
    const filtered = category ? rows.filter(p => p.category === category) : rows;
    const sorted = [...filtered].sort(comparePlans);
    const byDate = new Map<LocalDate, Plan[]>();
    for (const p of sorted) { const l = byDate.get(p.plan_date); if (l) l.push(p); else byDate.set(p.plan_date, [p]); }
    const categories = [...new Set(rows.map(p => p.category).filter((c): c is string => !!c))].sort();
    return { all: sorted, byDate, categories, on: (d: LocalDate) => byDate.get(d) ?? [] };
  }, [rows, category]);
}

export function isOverdue(p: Plan, today: LocalDate): boolean { return p.status === 'open' && p.plan_date < today; }
