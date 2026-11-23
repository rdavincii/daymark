import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Segmented, Select } from '@/ui/Field';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { createRoutine, setActiveRoutine, setWorkoutPrefs } from '@/data/actions';
import { cn } from '@/lib/cn';
import { weekdayName } from '@/lib/dates';
import { suggestedWeekdays } from '@/lib/workout/week';
import { toast } from '@/lib/toast';
import { EXERCISE_BY_ID, type Place } from '@/lib/workout/catalog';
import { GOALS, GOAL_IDS, LEVELS, LEVEL_IDS, recommend, startSets, type Goal, type Level } from '@/lib/workout/goals';
import type { WorkoutData } from './workoutData';

/** Goal, days a week and experience, the routine that fits them, and the habit that workouts tick off. */
export function PlanCard({ data, place }: { data: WorkoutData; place: Place }) {
  const { ctx } = useSettings();
  const habits = useRows('habits').filter(h => !h.archived_at);
  const { plan } = data;
  const rec = useMemo(() => recommend(plan, place), [plan, place]);
  const using = data.active?.name === rec.name;

  // Always save all three together so the plan counts as chosen even if only one was changed.
  const save = (patch: Partial<{ goal: Goal; days: number; level: Level; weekdays: number[] }>) => setWorkoutPrefs(ctx, { goal: plan.goal, days: plan.days, level: plan.level, ...patch });
  // The chosen weekdays are the source of truth for how many days a week; the count and the days are always saved together.
  const setDays = (weekdays: number[]) => weekdays.length >= 1 && save({ weekdays, days: weekdays.length });
  const toggle = (d: number) => setDays(data.weekdays.includes(d) ? data.weekdays.filter(x => x !== d) : [...data.weekdays, d]);

  function adopt() {
    const r = createRoutine(ctx, { name: rec.name, days: rec.days });
    setActiveRoutine(ctx, r.id);
    toast('Routine added and set as active', { kind: 'success' });
  }

  return (
    <Card className="p-4 space-y-5">
      <div>
        <h2 className="font-display text-lg font-semibold">Your goal</h2>
        <p className="text-sm text-muted">Everything else in Workout adapts to this: sets, rep ranges, weekly targets and the routine below.</p>
      </div>

      <div role="group" aria-label="Goal" className="grid gap-2 sm:grid-cols-2">
        {GOAL_IDS.map(g => (
          <button key={g} type="button" aria-pressed={plan.goal === g} onClick={() => save({ goal: g })}
            className={cn('press text-left rounded-md border px-3 py-2.5 min-h-11', plan.goal === g && data.configured ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-surface-2')}>
            <span className="block font-medium">{GOALS[g].label}</span>
            <span className="block text-xs text-muted">{GOALS[g].blurb}</span>
          </button>
        ))}
      </div>

      <Segmented label="Training days a week" value={plan.days} onChange={days => save({ days, weekdays: suggestedWeekdays(days) })} options={[2, 3, 4, 5, 6].map(n => ({ value: n, label: `${n}` }))} />
      <div role="group" aria-label="Which days do you train?" className="space-y-2">
        <p className="text-sm font-medium">Which days do you train?</p>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6, 0].map(d => {
            const on = data.weekdays.includes(d);
            return <button key={d} type="button" aria-pressed={on} onClick={() => toggle(d)}
              className={cn('press min-h-11 min-w-12 rounded-md border px-3 text-sm font-medium', on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface')}>{weekdayName(d)}</button>;
          })}
        </div>
        <p className="text-xs text-muted">{data.weekdays.length} training {data.weekdays.length === 1 ? 'day' : 'days'}; {7 - data.weekdays.length} rest. {data.daysChosen ? '' : 'Tap a day to confirm your own days. '}Daymark plans the routine on these days and shows the rest of the week as rest days.</p>
      </div>
      <Segmented label="Experience" value={plan.level} onChange={level => save({ level })} options={LEVEL_IDS.map(l => ({ value: l, label: LEVELS[l].label }))} />
      <p className="text-xs text-muted -mt-3">{LEVELS[plan.level].blurb}</p>

      <div className="rounded-md bg-accent-soft p-3 space-y-2">
        <p className="text-sm font-semibold text-accent flex items-center gap-1.5"><Sparkles size={16} aria-hidden /> Recommended for you</p>
        <p className="font-semibold">{rec.name}</p>
        <ul className="text-sm space-y-0.5 text-ink/80">{rec.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
        <ul className="text-xs text-muted space-y-0.5">
          {rec.days.map(d => <li key={d.key}><span className="font-medium text-ink">{d.name}:</span> {d.exercises.map(id => EXERCISE_BY_ID.get(id)?.name ?? id).join(', ')}</li>)}
        </ul>
        <Button block disabled={using} onClick={adopt}>{using ? 'You are using this routine' : 'Use this routine'}</Button>
      </div>

      <ul className="text-sm text-muted space-y-1 list-disc pl-5">
        <li>Start each new exercise with {startSets(plan)} sets and rest {GOALS[plan.goal].rest} between sets.</li>
        {GOALS[plan.goal].tips.map((t, i) => <li key={i}>{t}</li>)}
      </ul>

      <Select label="Habit that workouts tick off" value={data.habitOff ? 'off' : data.habitId ?? 'auto'}
        hint="When you finish a workout, this habit is marked done for that day. If you delete the workout, the tick goes too."
        onChange={e => setWorkoutPrefs(ctx, { habit_id: e.target.value === 'auto' ? '' : e.target.value })}>
        <option value="auto">Automatic (a habit called Workout, created if needed)</option>
        {habits.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
        <option value="off">Don’t tick a habit</option>
      </Select>
    </Card>
  );
}
