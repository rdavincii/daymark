import { useMemo } from 'react';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { addDays, type LocalDate } from '@/lib/dates';
import { IRRITATED_NOTE, pausedNow, suggestions } from '@/lib/skincare';
import { skincarePrefs } from '@/data/actions';

export interface RoutineState { done: boolean; irritated: boolean }

/** Skincare settings plus what was done today, recent irritation and the suggestions that follow from them. */
export function useSkincare() {
  const { ctx, today, profile } = useSettings();
  const comps = useRows('habit_completions');
  const prefs = useMemo(() => skincarePrefs(ctx), [ctx, profile]);   // profile changes when settings are saved
  return useMemo(() => {
    const mine = comps.filter(c => c.status === 'done' && (c.habit_id === prefs.amHabit || c.habit_id === prefs.pmHabit));
    const state = (id: string | null, date: LocalDate): RoutineState => {
      const c = mine.find(x => x.habit_id === id && x.local_date === date);
      return { done: !!c, irritated: !!c?.note?.includes(IRRITATED_NOTE) };
    };
    const irritated = [...new Set(mine.filter(c => c.note?.includes(IRRITATED_NOTE)).map(c => c.local_date))];
    const from = addDays(today, -27);
    const pmDone28 = mine.filter(c => c.habit_id === prefs.pmHabit && c.local_date >= from && c.local_date <= today).length;
    return {
      cfg: prefs, configured: prefs.configured,
      am: state(prefs.amHabit, today), pm: state(prefs.pmHabit, today),
      paused: pausedNow(irritated, today),
      suggestions: suggestions(prefs, { today, irritated, pmDone28 }),
    };
  }, [comps, prefs, today]);
}
