import { useMemo } from 'react';
import { useRows } from '@/data/DataProvider';
import { GRATITUDE_FIELDS, hasGratitudeContent } from '@/data/actions';
import type { LocalDate } from '@/lib/dates';
import type { DailyCheckin, GratitudeEntry, JournalEntry } from '@/types/db';

export function useGratitude() {
  const rows = useRows('gratitude_entries');
  return useMemo(() => {
    const entries = rows.filter(hasGratitudeContent).sort((a, b) => b.local_date.localeCompare(a.local_date));
    const byDate = new Map<LocalDate, GratitudeEntry>(entries.map(e => [e.local_date, e]));
    return { entries, byDate, dates: new Set(byDate.keys()) };
  }, [rows]);
}

export function useJournal() {
  const rows = useRows('journal_entries');
  return useMemo(() => {
    const entries = [...rows].sort((a, b) => b.local_date.localeCompare(a.local_date) || b.created_at.localeCompare(a.created_at));
    return { entries };
  }, [rows]);
}

export function useCheckins() {
  const rows = useRows('daily_checkins');
  return useMemo(() => {
    const sorted = [...rows].sort((a, b) => b.local_date.localeCompare(a.local_date));
    const byDate = new Map<LocalDate, DailyCheckin>(sorted.map(c => [c.local_date, c]));
    return { all: sorted, byDate };
  }, [rows]);
}

/** The non-empty gratitude lines of an entry, in order. */
export function gratitudeLines(g: GratitudeEntry): { label: string; text: string }[] {
  const labels: Record<string, string> = {
    grateful_1: 'Grateful for', grateful_2: 'Grateful for', grateful_3: 'Grateful for', person: 'Appreciated', happy_moment: 'Happy moment',
    learned: 'Learned', achievement: 'Proud of', free_text: 'Note',
  };
  return GRATITUDE_FIELDS.filter(f => (g[f] ?? '').trim()).map(f => ({ label: labels[f]!, text: g[f]!.trim() }));
}

export const journalSnippet = (e: JournalEntry, max = 140) => {
  const t = (e.body || e.title).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

/** Case-insensitive text match used by the search boxes. */
export const matches = (haystack: (string | null | undefined)[], q: string) => {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return needle.split(/\s+/).every(w => haystack.some(h => (h ?? '').toLowerCase().includes(w)));
};
