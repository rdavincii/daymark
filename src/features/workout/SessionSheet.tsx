import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Wand2, X } from 'lucide-react';
import { Sheet } from '@/ui/Sheet';
import { Button, IconButton } from '@/ui/Button';
import { TextArea, TextInput } from '@/ui/Field';
import { Card } from '@/ui/Card';
import { useConfirm } from '@/ui/Confirm';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { deleteWorkout, finishWorkout, moveWorkout, reopenWorkout, saveWorkoutLog, toSessionData } from '@/data/actions';
import { addDays } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { amount, muscleLabel, type Place } from '@/lib/workout/catalog';
import { GOALS, parsePlan } from '@/lib/workout/goals';
import { parseLog, resolve, setsPerMuscle, suggestProgression, type LoggedExercise, type WorkoutSet } from '@/lib/workout/analysis';
import { ExercisePicker } from './ExercisePicker';

const kgText = (kg: number) => (kg > 0 ? ` at ${kg} kg` : '');

/** A number box that keeps what you type until you leave it, so "7." or an empty box never gets rewritten under your finger. */
function NumInput({ value, onCommit, label, max, decimal }: { value: number; onCommit: (n: number) => void; label: string; max: number; decimal?: boolean }) {
  const show = (v: number) => (v ? String(v) : '');
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value]);
  const commit = () => {
    const t = text.trim();
    const n = t === '' ? 0 : Number(t.replace(',', '.'));
    if (Number.isFinite(n) && n >= 0 && n <= max) onCommit(decimal ? Math.round(n * 100) / 100 : Math.round(n));
    else setText(show(value));
  };
  return (
    <input
      aria-label={label} inputMode={decimal ? 'decimal' : 'numeric'} value={text} placeholder="0"
      onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="w-full min-h-11 text-center bg-surface text-ink border border-line-strong rounded-md focus-visible:outline-2 focus-visible:outline-accent"
    />
  );
}

export function SessionSheet({ id, place, onClose }: { id: string | null; place: Place; onClose: () => void }) {
  const { ctx, today, profile } = useSettings();
  const { plan } = parsePlan(profile.onboarding.workout);
  const rows = useRows('workout_sessions');
  const confirm = useConfirm();
  const [picking, setPicking] = useState(false);
  const row = id ? rows.find(r => r.id === id) ?? null : null;
  const exercises = useMemo(() => parseLog(row?.log), [row?.log]);

  // History and weekly volume exclude this workout, so "last time" and the set suggestion mean the previous sessions.
  const others = useMemo(() => rows.filter(r => r.id !== id).map(toSessionData), [rows, id]);
  const week = useMemo(() => setsPerMuscle(others, addDays(today, -6), today), [others, today]);

  if (!row) return <Sheet open={false} onClose={onClose} title="Workout">{null}</Sheet>;
  const done = !!row.finished_at;

  const save = (next: LoggedExercise[]) => saveWorkoutLog(ctx, row.id, next);
  const setSets = (ei: number, sets: WorkoutSet[]) => save(exercises.map((e, i) => (i === ei ? { ...e, sets } : e)));
  const suggestion = (e: LoggedExercise) => suggestProgression(e.ex, others, today, week[resolve(e)?.primary ?? 'chest'], plan);

  function finish() {
    const mins = (Date.now() - Date.parse(row!.created_at)) / 60000;
    const res = finishWorkout(ctx, row!.id, mins > 0 && mins <= 240 ? mins : null);
    if (!res) { toast('Log at least one set first.', { kind: 'info' }); return; }
    toast(!res.habit ? 'Workout finished' : res.created ? `Workout finished. Added a “${res.habit}” habit and ticked it.` : `Workout finished. “${res.habit}” ticked in Habits.`, { kind: 'success' });
    onClose();
  }

  async function remove() {
    if (!(await confirm({ title: 'Delete this workout?', message: 'The sets you logged will be removed and no longer count toward your analysis.', confirmLabel: 'Delete', danger: true }))) return;
    deleteWorkout(ctx, row!.id); onClose();
  }

  return (
    <>
      <Sheet open={!!id} onClose={onClose} title={done ? 'Workout' : 'Workout in progress'} wide
        footer={<div className="flex gap-3">
          <IconButton label="Delete workout" variant="secondary" onClick={remove}><Trash2 size={18} /></IconButton>
          {done ? <><Button variant="secondary" className="flex-1" onClick={() => reopenWorkout(ctx, row.id)}>Edit again</Button><Button className="flex-1" onClick={onClose}>Done</Button></>
            : <Button className="flex-1" onClick={finish}>Finish workout</Button>}
        </div>}>
        <div className="space-y-4">
          <TextInput label="Date" type="date" value={row.local_date} max={today} onChange={e => e.target.value && moveWorkout(ctx, row.id, e.target.value)}
            hint={row.local_date === today ? undefined : 'Back-dated. It counts on this day.'} />
          <TextInput label="Name" defaultValue={row.title} key={row.id} maxLength={80}
            onBlur={e => { if (e.target.value.trim() !== row.title) saveWorkoutLog(ctx, row.id, exercises, { title: e.target.value }); }} />

          {exercises.length === 0 && <p className="text-sm text-muted text-center py-3">Add your first exercise to begin.</p>}

          {exercises.map((e, ei) => {
            const r = resolve(e);
            const sug = suggestion(e);
            return (
              <Card key={`${e.ex}-${ei}`} className="p-3 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{r?.name ?? e.name ?? e.ex}</p>
                    {r && <p className="text-xs text-muted">{muscleLabel(r.primary)}{r.secondary.length ? ` · also ${r.secondary.map(muscleLabel).join(', ').toLowerCase()}` : ''}</p>}
                  </div>
                  <IconButton label={`Remove ${r?.name ?? 'exercise'}`} className="-mr-2 -mt-1" onClick={() => save(exercises.filter((_, i) => i !== ei))}><X size={18} /></IconButton>
                </div>

                <div className="rounded-md bg-accent-soft text-accent px-3 py-2 text-sm">
                  <p className="font-semibold">{sug.headline}</p>
                  {sug.tag !== 'start' && <p className="text-xs mt-0.5">Target: {sug.sets} × {amount(sug.reps, sug.unit)}{sug.kg > 0 ? ` at ${sug.kg} kg` : ''}</p>}
                  <p className="text-xs mt-0.5">Rest {GOALS[plan.goal].rest} between sets.</p>
                  <ul className="text-xs mt-1 space-y-0.5 text-ink/80">{sug.reasons.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </div>

                {e.sets.length > 0 && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[2rem_1fr_1fr_2.75rem] gap-2 text-xs text-muted text-center px-0.5">
                      <span>Set</span><span>kg</span><span>{sug.unit === 'sec' ? 'Seconds' : 'Reps'}</span><span />
                    </div>
                    {e.sets.map((s, si) => (
                      <div key={si} className="grid grid-cols-[2rem_1fr_1fr_2.75rem] gap-2 items-center">
                        <span className="text-sm text-muted text-center">{si + 1}</span>
                        <NumInput decimal max={1000} label={`Set ${si + 1} weight in kilograms`} value={s.kg} onCommit={kg => setSets(ei, e.sets.map((x, i) => (i === si ? { ...x, kg } : x)))} />
                        <NumInput max={1000} label={`Set ${si + 1} ${sug.unit === 'sec' ? 'seconds' : 'reps'}`} value={s.reps} onCommit={reps => setSets(ei, e.sets.map((x, i) => (i === si ? { ...x, reps } : x)))} />
                        <IconButton label={`Remove set ${si + 1}`} onClick={() => setSets(ei, e.sets.filter((_, i) => i !== si))}><X size={16} /></IconButton>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<Plus size={16} />}
                    onClick={() => { const last = e.sets[e.sets.length - 1]; setSets(ei, [...e.sets, last ? { ...last } : { reps: sug.reps, kg: sug.kg }]); }}>Add set</Button>
                  {e.sets.length === 0 && sug.tag !== 'start' && (
                    <Button size="sm" variant="soft" icon={<Wand2 size={16} />}
                      onClick={() => setSets(ei, Array.from({ length: sug.sets }, () => ({ reps: sug.reps, kg: sug.kg })))}>
                      Fill target: {sug.sets} × {amount(sug.reps, sug.unit)}{kgText(sug.kg)}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}

          <Button variant="secondary" block icon={<Plus size={18} />} onClick={() => setPicking(true)}>Add exercise</Button>
          <TextArea label="Notes (optional)" defaultValue={row.note ?? ''} key={`n-${row.id}`} rows={2} maxLength={1000}
            onBlur={e => { if ((row.note ?? '') !== e.target.value.trim()) saveWorkoutLog(ctx, row.id, exercises, { note: e.target.value }); }} />
        </div>
      </Sheet>
      <ExercisePicker open={picking} place={place} onClose={() => setPicking(false)} onPick={e => save([...exercises, e])} />
    </>
  );
}
