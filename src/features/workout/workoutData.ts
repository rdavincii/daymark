import { useCallback, useMemo, useState } from 'react';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { toSessionData } from '@/data/actions';
import { analyze, parseRoutineDays, suggestNext, type Analysis, type NextWorkout, type SessionData } from '@/lib/workout/analysis';
import type { Place, RoutineDay } from '@/lib/workout/catalog';
import type { WorkoutRoutine, WorkoutSession } from '@/types/db';

const PLACE_KEY = 'dm-workout-place';

/** Gym or home. A per-device preference (it only filters what is suggested), so it is not synced. */
export function usePlace(): [Place, (p: Place) => void] {
  const [place, setPlace] = useState<Place>(() => {
    try { return localStorage.getItem(PLACE_KEY) === 'home' ? 'home' : 'gym'; } catch { return 'gym'; }
  });
  const set = useCallback((p: Place) => {
    setPlace(p);
    try { localStorage.setItem(PLACE_KEY, p); } catch { /* private mode: the choice just lasts until reload */ }
  }, []);
  return [place, set];
}

export interface WorkoutData {
  rows: readonly WorkoutSession[];
  /** Oldest first. */
  sessions: SessionData[];
  routines: WorkoutRoutine[];
  active: WorkoutRoutine | null;
  days: RoutineDay[];
  analysis: Analysis;
  next: NextWorkout;
  /** An unfinished workout dated today, if any. */
  inProgress: WorkoutSession | null;
}

/** Everything the workout screens need, recomputed only when workouts, routines or the date change. */
export function useWorkoutData(): WorkoutData {
  const rows = useRows('workout_sessions');
  const routineRows = useRows('workout_routines');
  const { today } = useSettings();
  return useMemo(() => {
    const sessions = rows.map(toSessionData).sort((a, b) => a.local_date.localeCompare(b.local_date) || a.id.localeCompare(b.id));
    const routines = [...routineRows].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const active = routines.find(r => r.active) ?? null;
    const days = active ? parseRoutineDays(active.days) : [];
    const inProgress = rows.filter(s => !s.finished_at && s.local_date === today).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
    return { rows, sessions, routines, active, days, analysis: analyze(sessions, today), next: suggestNext(sessions, days, today), inProgress };
  }, [rows, routineRows, today]);
}
