import { Check, Dumbbell, Play } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { startWorkout, workoutHabitDone } from '@/data/actions';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { EXERCISE_BY_ID } from '@/lib/workout/catalog';
import { useWorkoutData } from '@/features/workout/workoutData';

/** Shown on Today once a routine is active: what to train today, or a way back into a workout in progress. */
export function TodayWorkout() {
  const { ctx, today } = useSettings();
  const data = useWorkoutData();
  const go = useNavigate();
  useRows('habit_completions'); // re-render when the habit is ticked or unticked
  const { active, next, inProgress } = data;
  if (!active) return null;

  const loggedToday = data.rows.some(r => r.finished_at && r.local_date === today);
  // A tick made by hand counts as done too, and unticking it brings the planned workout back.
  const tickedToday = !loggedToday && workoutHabitDone(ctx, today);
  const doneToday = loggedToday || tickedToday;
  const open = (id: string) => go(`/workout?open=${id}`);
  const start = () => open(startWorkout(ctx, { title: next.title, routine_id: active.id, day_key: next.day?.key ?? null, exercises: (next.day?.exercises ?? []).map(ex => ({ ex, sets: [] })) }).id);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted"><Dumbbell size={14} aria-hidden /> Today’s workout</div>
      {inProgress ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><p className="font-semibold truncate">{inProgress.title}</p><p className="text-sm text-muted">In progress</p></div>
          <Button icon={<Play size={16} />} onClick={() => open(inProgress.id)}>Continue</Button>
        </div>
      ) : doneToday ? (
        <p className="flex items-center gap-2 font-medium"><Check size={18} className="text-accent" aria-hidden /> {tickedToday ? 'Marked done in Habits. Untick it there to see today’s plan again.' : 'Workout done today. Nice work.'}</p>
      ) : next.kind === 'rest' ? (
        <div><p className="font-semibold">Rest day</p><p className="text-sm text-muted">{next.reasons[0]}</p></div>
      ) : (
        <>
          <div>
            <p className="font-display text-lg font-semibold">{next.title}</p>
            {next.reasons[0] && <p className="text-sm text-muted">{next.reasons[0]}</p>}
          </div>
          {next.day && <p className="text-sm text-muted">{next.day.exercises.map(id => EXERCISE_BY_ID.get(id)?.name ?? id).join(' · ')}</p>}
          <Button block icon={<Play size={18} />} onClick={start}>Start workout</Button>
        </>
      )}
    </Card>
  );
}
