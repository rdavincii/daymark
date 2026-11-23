import { useCallback, useMemo, useState } from 'react';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { toSessionData } from '@/data/actions';
import { analyze, parseRoutineDays, suggestNext, type Analysis, type NextWorkout, type SessionData } from '@/lib/workout/analysis';
import type { Place, RoutineDay } from '@/lib/workout/catalog';
import { parsePlan, volumeScale, type WorkoutPlan } from '@/lib/workout/goals';
import { addDays, weekdayName, weekdayOf, type Weekday } from '@/lib/dates';
import { isRestDay, nextTraining, parseWeekdays, weekPlan, type WeekSlot } from '@/lib/workout/week';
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
  plan: WorkoutPlan;
  /** False until the person has chosen a goal; the defaults are used until then. */
  configured: boolean;
  habitId: string | null;
  habitOff: boolean;
  /** Days with a finished workout in the last 7 days. */
  weekDone: number;
  /** Chosen training weekdays (0 = Sunday); suggested ones until `daysChosen`. */
  weekdays: number[];
  daysChosen: boolean;
  week: WeekSlot[];
  /** Today is a rest day in the person's plan. `next` then says so; `ifTrain` is what they would do if they train anyway. */
  restDay: boolean;
  ifTrain: NextWorkout;
  /** The next planned session after today, e.g. "Wednesday: Pull". */
  upcoming: string | null;
}

/** Everything the workout screens need, recomputed only when workouts, routines or the date change. */
export function useWorkoutData(): WorkoutData {
  const rows = useRows('workout_sessions');
  const routineRows = useRows('workout_routines');
  const { today, profile, weekStart } = useSettings();
  const saved = profile.onboarding.workout;
  return useMemo(() => {
    const sessions = rows.map(toSessionData).sort((a, b) => a.local_date.localeCompare(b.local_date) || a.id.localeCompare(b.id));
    const routines = [...routineRows].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const active = routines.find(r => r.active) ?? null;
    const days = active ? parseRoutineDays(active.days) : [];
    // An unfinished workout from any past day still counts as in progress, so a back-dated log can be finished later.
    const inProgress = rows.filter(s => !s.finished_at && s.local_date <= today).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
    const { plan, configured, habitId, habitOff } = parsePlan(saved);
    const scale = volumeScale(plan);
    const weekDone = new Set(rows.filter(s => s.finished_at && s.local_date >= addDays(today, -6) && s.local_date <= today).map(s => s.local_date)).size;
    const { weekdays, saved: daysChosen } = parseWeekdays(saved, plan.days);
    const ifTrain = suggestNext(sessions, days, today, scale);
    const restDay = isRestDay(weekdays, daysChosen, today) && ifTrain.kind !== 'rest' && !inProgress;
    const up = restDay || ifTrain.kind === 'rest' ? nextTraining(sessions, days, weekdays, today) : null;
    const upcoming = up ? `${weekdayName(weekdayOf(up.date), true)}${up.label ? `: ${up.label}` : ''}` : null;
    const next: NextWorkout = restDay
      ? { ...ifTrain, kind: 'rest', title: 'Rest day', day: null, muscles: [], swap: null,
          reasons: ['Rest day in your plan. Muscles grow while you recover.', ...(upcoming ? [`Next session: ${upcoming}.`] : [])] }
      : ifTrain;
    return { rows, sessions, routines, active, days, analysis: analyze(sessions, today, scale), next, inProgress, plan, configured, habitId, habitOff, weekDone, weekdays, daysChosen, week: weekPlan(sessions, days, weekdays, today, weekStart as Weekday), restDay, ifTrain, upcoming };
  }, [rows, routineRows, today, saved, weekStart]);
}
