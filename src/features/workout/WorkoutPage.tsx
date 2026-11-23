import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Dumbbell, Play } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card, EmptyState, Section } from '@/ui/Card';
import { Segmented, TextInput } from '@/ui/Field';
import { startWorkout } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { cn } from '@/lib/cn';
import { formatDate, weekdayName } from '@/lib/dates';
import { EXERCISES, EXERCISE_BY_ID, MUSCLE_BY_ID, amount, fitsPlace, muscleLabel, type Place } from '@/lib/workout/catalog';
import { sessionTotals, suggestProgression, type Need, type SessionData } from '@/lib/workout/analysis';
import { GOALS, startSets } from '@/lib/workout/goals';
import { BodyTab } from './BodyTab';
import { RoutineTab } from './RoutineTab';
import { SessionSheet } from './SessionSheet';
import { usePlace, useWorkoutData, type WorkoutData } from './workoutData';

type Tab = 'today' | 'body' | 'routine' | 'history';

/** One sensible exercise for each of the muscles that most need work (a compound lift first). */
function exercisesFor(muscles: Need[], place: Place): string[] {
  const picks = muscles.filter(m => m.score > 0.05).slice(0, 4);
  const mine = (id: string) => EXERCISES.filter(e => e.primary === id && fitsPlace(e, place));
  return (picks.length ? picks : muscles.slice(0, 3)).map(m => (mine(m.id).find(e => e.compound) ?? mine(m.id)[0])?.id).filter((x): x is string => !!x);
}


/** The week on the person's chosen days: what is done, what is planned on each training day, and the rest days. */
function WeekStrip({ data, onSetup }: { data: WorkoutData; onSetup: () => void }) {
  return (
    <Card className="p-3 space-y-2">
      <ol className="grid grid-cols-7 gap-1.5" aria-label="This week's plan">
        {data.week.map(d => (
          <li key={d.date} className={cn('rounded-md border px-1 py-2 text-center min-w-0', d.isToday ? 'border-accent bg-accent-soft' : 'border-line')}
            aria-label={`${weekdayName(d.weekday, true)}: ${d.done ? `done, ${d.label}` : d.kind === 'rest' ? 'rest day' : d.missed ? 'missed' : d.label ?? 'workout'}`}>
            <p className="text-[11px] font-semibold text-muted">{weekdayName(d.weekday)}</p>
            <p className="h-5 grid place-items-center text-accent">{d.done ? <Check size={16} aria-hidden /> : d.kind === 'rest' ? <span className="text-[11px] text-muted">Rest</span> : <Dumbbell size={14} aria-hidden className={d.missed ? 'text-muted' : ''} />}</p>
            <p className="text-[10px] leading-tight text-muted truncate">{d.kind === 'train' || d.done ? (d.label ?? (d.missed ? 'Missed' : '')) : ''}</p>
          </li>
        ))}
      </ol>
      {!data.daysChosen && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted">These are suggested days. Choose the days you actually train; the rest become rest days.</p>
          <Button size="sm" variant="secondary" onClick={onSetup}>Choose days</Button>
        </div>
      )}
    </Card>
  );
}

function TodayTab({ data, place, onOpen, onSetup }: { data: WorkoutData; place: Place; onOpen: (id: string) => void; onSetup: () => void }) {
  const { ctx, today, dateFormat } = useSettings();
  const { next, inProgress, analysis, plan } = data;
  const [logDate, setLogDate] = useState(today);
  const goal = GOALS[plan.goal];

  const begin = (title: string, exercises: string[], dayKey: string | null = null) =>
    onOpen(startWorkout(ctx, { date: logDate, title, routine_id: dayKey ? data.active?.id ?? null : null, day_key: dayKey, exercises: exercises.map(ex => ({ ex, sets: [] })) }).id);

  const weekSets = (id: keyof typeof MUSCLE_BY_ID) => analysis.muscles.find(m => m.id === id)?.weekSets ?? 0;

  return (
    <div className="space-y-5">
      <Card className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{formatDate(today, dateFormat, { long: true, year: true })}</p>
            <p className="font-semibold">{data.configured ? goal.label : 'Set your goal'}</p>
          </div>
          {data.configured && <p className="text-right shrink-0"><span className="font-display text-xl">{data.weekDone}</span><span className="text-sm text-muted"> of {plan.days} workouts this week</span></p>}
        </div>
        {data.configured ? (
          <>
            <div className="h-2 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-label="Workouts this week" aria-valuemin={0} aria-valuemax={plan.days} aria-valuenow={Math.min(data.weekDone, plan.days)}>
              <div className="h-full bg-accent rounded-full" style={{ width: `${Math.min(100, (data.weekDone / plan.days) * 100)}%` }} />
            </div>
            <p className="text-sm text-muted">{startSets(plan)} sets per exercise · rest {goal.rest} · {goal.blurb}</p>
          </>
        ) : (
          <>
            <p className="text-sm text-muted">Tell Daymark what you are training for and how often, and it will pick the routine, set counts and rep ranges to match.</p>
            <Button variant="secondary" onClick={onSetup}>Choose my goal</Button>
          </>
        )}
      </Card>

      {data.configured && <WeekStrip data={data} onSetup={onSetup} />}

      {inProgress && (
        <Card className="p-4 flex items-center justify-between gap-3 border-accent">
          <div className="min-w-0"><p className="text-xs font-semibold text-accent uppercase tracking-wide">In progress</p><p className="font-semibold truncate">{inProgress.title}</p>{inProgress.local_date !== today && <p className="text-xs text-muted">{formatDate(inProgress.local_date, dateFormat, { year: true })}</p>}</div>
          <Button icon={<Play size={16} />} onClick={() => onOpen(inProgress.id)}>Continue</Button>
        </Card>
      )}

      <Section title="Up next">
        <Card className="p-4 space-y-4">
          <div>
            <h2 className="font-display text-xl font-semibold">{next.title}</h2>
            <ul className="mt-1 space-y-0.5 text-sm text-muted">{next.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          </div>

          {next.muscles.length > 0 && next.kind !== 'rest' && (
            <ul className="flex flex-wrap gap-2" aria-label="Muscles to train">
              {next.muscles.slice(0, 6).map(m => (
                <li key={m.id} className="text-xs rounded-full bg-surface-2 px-2.5 py-1">
                  {muscleLabel(m.id)} · {m.weekSets} sets{m.readyInDays > 0 ? ` · ${m.readyInDays}d to recover` : ''}
                </li>
              ))}
            </ul>
          )}

          {next.day && next.day.exercises.length > 0 && (
            <ul className="space-y-1.5">
              {next.day.exercises.map(id => {
                const def = EXERCISE_BY_ID.get(id)!;
                const s = suggestProgression(id, data.sessions, today, weekSets(def.primary), data.plan);
                return (
                  <li key={id} className="rounded-md border border-line px-3 py-2">
                    <p className="text-sm font-medium">{def.name}</p>
                    <p className="text-xs text-muted">{s.tag === 'start' ? `Start with 3 sets of ${def.reps[0]}–${amount(def.reps[1], def.unit)}` : `${s.sets} × ${amount(s.reps, s.unit)}${s.kg > 0 ? ` at ${s.kg} kg` : ''} · ${s.headline}`}</p>
                  </li>
                );
              })}
            </ul>
          )}

          <TextInput label="Log this workout for" type="date" value={logDate} max={today} onChange={e => e.target.value && setLogDate(e.target.value)}
            hint={logDate === today ? 'Today. Pick an earlier day to log a workout you forgot.' : 'Back-dated: it counts on that day in your analysis and habits.'} />

          {next.kind === 'rest'
            ? <Button variant="secondary" block onClick={() => data.ifTrain.day ? begin(data.ifTrain.title, data.ifTrain.day.exercises, data.ifTrain.day.key) : begin('Workout', [])}>{data.restDay ? 'Train anyway' : 'Start an empty workout'}</Button>
            : <Button block icon={<Play size={18} />} onClick={() => begin(next.title, next.day ? next.day.exercises : exercisesFor(next.muscles, place), next.day?.key ?? null)}>Start {next.title.toLowerCase()}</Button>}
        </Card>
      </Section>

      {next.swap && (
        <Card className="p-4 space-y-3 bg-warn-soft border-warn/30">
          <p className="text-sm"><span className="font-semibold">Better fit today:</span> {next.swap.title}. {next.swap.muscles.filter(m => m.score > 0.05).slice(0, 3).map(m => muscleLabel(m.id).toLowerCase()).join(', ')} {'are'} rested and behind on weekly volume.</p>
          <Button variant="secondary" onClick={() => begin(next.swap!.title, exercisesFor(next.swap!.muscles, place))}>Train {next.swap.title.toLowerCase()} instead</Button>
        </Card>
      )}

      <Button variant="ghost" block onClick={() => begin('Workout', [])}>Start an empty workout</Button>
    </div>
  );
}

function HistoryTab({ data, onOpen }: { data: WorkoutData; onOpen: (id: string) => void }) {
  const { dateFormat } = useSettings();
  const list = [...data.rows].sort((a, b) => b.local_date.localeCompare(a.local_date) || b.created_at.localeCompare(a.created_at));
  const byId = new Map<string, SessionData>(data.sessions.map(s => [s.id, s]));
  if (list.length === 0) return <EmptyState icon={<Dumbbell size={24} />} title="No workouts yet">Start one from the Today tab and it will show up here.</EmptyState>;
  return (
    <ul className="space-y-2.5 dm-stagger">
      {list.map(r => {
        const s = byId.get(r.id)!;
        const t = sessionTotals(s);
        return (
          <li key={r.id}>
            <button type="button" onClick={() => onOpen(r.id)} className="press w-full text-left">
              <Card className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold truncate">{r.title}</p>
                  <span className="text-xs text-muted shrink-0">{formatDate(r.local_date, dateFormat, { year: true })}</span>
                </div>
                <p className="text-sm text-muted">{t.exercises} exercises · {t.sets} sets{t.volumeKg > 0 ? ` · ${t.volumeKg.toLocaleString()} kg lifted` : ''}{r.duration_min ? ` · ${r.duration_min} min` : ''}{r.finished_at ? '' : ' · not finished'}</p>
              </Card>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function WorkoutPage() {
  const [tab, setTab] = useState<Tab>('today');
  const [openId, setOpenId] = useState<string | null>(null);
  const data = useWorkoutData();
  const [place, setPlace] = usePlace();
  // Today's workout card links here with ?open=<session id>
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const id = params.get('open');
    const t = params.get('tab');
    if (t === 'routine') setTab('routine');
    if (id || t) { if (id) setOpenId(id); setParams({}, { replace: true }); }
  }, [params, setParams]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-semibold">Workout</h1>
        <p className="text-sm text-muted">Rotate muscle groups, see what is lagging, and get a target for every set. Gym or home, your choice.</p>
      </header>
      <Segmented label="Where do you train?" value={place} onChange={setPlace} options={[{ value: 'gym', label: 'Gym' }, { value: 'home', label: 'Home' }]} />
      <Segmented label="Workout section" value={tab} onChange={setTab}
        options={[{ value: 'today', label: 'Today' }, { value: 'body', label: 'Body' }, { value: 'routine', label: 'Plan' }, { value: 'history', label: 'History' }]} />
      {tab === 'today' && <TodayTab data={data} place={place} onOpen={setOpenId} onSetup={() => setTab('routine')} />}
      {tab === 'body' && <BodyTab data={data} place={place} onOpen={setOpenId} />}
      {tab === 'routine' && <RoutineTab data={data} place={place} />}
      {tab === 'history' && <HistoryTab data={data} onOpen={setOpenId} />}
      <p className="text-xs text-muted text-center">Suggestions are general guidelines, not medical advice. Go lighter if something hurts.</p>
      <SessionSheet id={openId} place={place} onClose={() => setOpenId(null)} />
    </div>
  );
}
