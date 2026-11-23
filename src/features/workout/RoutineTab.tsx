import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { Card, EmptyState, Section } from '@/ui/Card';
import { TextInput } from '@/ui/Field';
import { useConfirm } from '@/ui/Confirm';
import { createRoutine, deleteRoutine, setActiveRoutine, updateRoutine, validateRoutine } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import { parseRoutineDays } from '@/lib/workout/analysis';
import { EXERCISE_BY_ID, TEMPLATES, dayMuscles, muscleLabel, type Place, type RoutineDay, type RoutineTemplate } from '@/lib/workout/catalog';
import { ExercisePicker } from './ExercisePicker';
import { PlanCard } from './PlanCard';
import { WatchCard } from './WatchCard';
import type { WorkoutRoutine } from '@/types/db';
import type { WorkoutData } from './workoutData';

type Editing = { routine?: WorkoutRoutine; template?: RoutineTemplate };

const blankDay = (n: number): RoutineDay => ({ key: `d${n}-${Math.random().toString(36).slice(2, 6)}`, name: `Day ${n}`, exercises: [] });

function RoutineEditor({ editing, place, onClose }: { editing: Editing; place: Place; onClose: () => void }) {
  const { ctx } = useSettings();
  const [name, setName] = useState(editing.routine?.name ?? editing.template?.name ?? '');
  const [days, setDays] = useState<RoutineDay[]>(() =>
    editing.routine ? parseRoutineDays(editing.routine.days) : editing.template ? structuredClone(editing.template.days) : [blankDay(1)]);
  const [picking, setPicking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const patchDay = (i: number, p: Partial<RoutineDay>) => setDays(d => d.map((x, j) => (j === i ? { ...x, ...p } : x)));

  function save() {
    const input = { name, days };
    const problem = validateRoutine(input);
    if (problem) { setError(problem); return; }
    if (editing.routine) { updateRoutine(ctx, editing.routine.id, input); toast('Routine updated', { kind: 'success' }); }
    else { createRoutine(ctx, input); toast('Routine added', { kind: 'success' }); }
    onClose();
  }

  return (
    <>
      <Sheet open onClose={onClose} title={editing.routine ? 'Edit routine' : 'New routine'} wide
        footer={<div className="flex gap-3"><Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button><Button className="flex-1" onClick={save}>Save routine</Button></div>}>
        <div className="space-y-4">
          <TextInput label="Routine name" value={name} maxLength={60} onChange={e => { setName(e.target.value); setError(null); }} />
          <p className="text-sm text-muted">Days run in order and repeat. Daymark suggests the next day, and warns you if its muscles haven’t recovered.</p>

          {days.map((d, i) => (
            <Card key={d.key} className="p-3 space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1"><TextInput label={`Day ${i + 1} name`} value={d.name} maxLength={40} onChange={e => patchDay(i, { name: e.target.value })} /></div>
                {days.length > 1 && <Button variant="ghost" size="sm" onClick={() => setDays(x => x.filter((_, j) => j !== i))}>Remove day</Button>}
              </div>
              <ul className="space-y-1.5">
                {d.exercises.map(id => (
                  <li key={id} className="flex items-center justify-between gap-2 rounded-md bg-surface-2 pl-3 pr-1 min-h-10 text-sm">
                    <span>{EXERCISE_BY_ID.get(id)?.name ?? id}</span>
                    <button type="button" aria-label={`Remove ${EXERCISE_BY_ID.get(id)?.name ?? id}`} className="press size-10 grid place-items-center text-muted hover:text-ink"
                      onClick={() => patchDay(i, { exercises: d.exercises.filter(x => x !== id) })}><X size={16} /></button>
                  </li>
                ))}
              </ul>
              {d.exercises.length > 0 && <p className="text-xs text-muted">Trains: {dayMuscles(d).map(muscleLabel).join(', ')}</p>}
              <Button size="sm" variant="secondary" icon={<Plus size={16} />} onClick={() => setPicking(i)}>Add exercise</Button>
            </Card>
          ))}
          {days.length < 7 && <Button variant="secondary" block icon={<Plus size={18} />} onClick={() => setDays(d => [...d, blankDay(d.length + 1)])}>Add a day</Button>}
          {error && <p role="alert" className="text-sm text-danger bg-danger-soft rounded-md px-3 py-2">{error}</p>}
        </div>
      </Sheet>
      <ExercisePicker open={picking !== null} onClose={() => setPicking(null)} allowCustom={false} place={place}
        onPick={e => { if (picking !== null) setDays(d => d.map((x, j) => (j === picking && !x.exercises.includes(e.ex) ? { ...x, exercises: [...x.exercises, e.ex] } : x))); }} />
    </>
  );
}

export function RoutineTab({ data, place }: { data: WorkoutData; place: Place }) {
  const { ctx } = useSettings();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Editing | null>(null);

  async function remove(r: WorkoutRoutine) {
    if (!(await confirm({ title: `Delete ${r.name}?`, message: 'Your logged workouts stay. Only the routine plan is removed.', confirmLabel: 'Delete', danger: true }))) return;
    deleteRoutine(ctx, r.id);
  }

  return (
    <div className="space-y-5">
      <PlanCard data={data} place={place} />
      <WatchCard data={data} />
      {data.routines.length === 0 ? (
        <EmptyState icon={<Check size={24} />} title="No routine yet">Pick a template below to get a rotation, or build your own. You can also train without one.</EmptyState>
      ) : (
        <Section title="Your routines">
          <ul className="space-y-2.5">
            {data.routines.map(r => {
              const days = parseRoutineDays(r.days);
              return (
                <li key={r.id}><Card className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">{r.name}</p>
                      <p className="text-sm text-muted">{days.map(d => d.name).join(' → ') || 'No days'}</p>
                    </div>
                    {r.active && <span className="shrink-0 text-xs font-semibold rounded-full bg-accent-soft text-accent px-2.5 py-1">Active</span>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!r.active && <Button size="sm" variant="soft" onClick={() => setActiveRoutine(ctx, r.id)}>Make active</Button>}
                    <Button size="sm" variant="secondary" onClick={() => setEditing({ routine: r })}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(r)}>Delete</Button>
                  </div>
                </Card></li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section title={place === 'home' ? 'Start from a home template' : 'Start from a gym template'}>
        <ul className="space-y-2.5">
          {TEMPLATES.filter(t => t.place === place).map(t => (
            <li key={t.id}>
              <button type="button" onClick={() => setEditing({ template: t })} className="press w-full text-left">
                <Card className="p-3"><p className="font-semibold">{t.name}</p><p className="text-sm text-muted">{t.blurb}</p></Card>
              </button>
            </li>
          ))}
        </ul>
        <Button variant="secondary" block icon={<Plus size={18} />} onClick={() => setEditing({})}>Build my own</Button>
      </Section>

      {editing && <RoutineEditor key={editing.routine?.id ?? editing.template?.id ?? 'new'} editing={editing} place={place} onClose={() => setEditing(null)} />}
    </div>
  );
}
