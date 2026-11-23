import { useEffect, useState } from 'react';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { Chip, Select, TextInput } from '@/ui/Field';
import { EXERCISES, MUSCLES, fitsPlace, muscleLabel, type MuscleId, type Place } from '@/lib/workout/catalog';
import { customId, type LoggedExercise } from '@/lib/workout/analysis';

export function ExercisePicker({ open, onClose, onPick, place, muscle: initial = null, allowCustom = true }: {
  open: boolean; onClose: () => void; onPick: (e: LoggedExercise) => void; place: Place; muscle?: MuscleId | null; allowCustom?: boolean;
}) {
  const [homeOnly, setHomeOnly] = useState(place === 'home');
  useEffect(() => setHomeOnly(place === 'home'), [place, open]);
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleId | 'all'>(initial ?? 'all');
  const [custom, setCustom] = useState(false);
  const [name, setName] = useState('');
  const [primary, setPrimary] = useState<MuscleId>(initial ?? 'chest');

  const q = query.trim().toLowerCase();
  const list = EXERCISES.filter(e => fitsPlace(e, homeOnly ? 'home' : 'gym') && (muscle === 'all' || e.primary === muscle || e.secondary.includes(muscle)) && (!q || e.name.toLowerCase().includes(q)));

  const pick = (e: LoggedExercise) => { onPick(e); setQuery(''); setCustom(false); setName(''); onClose(); };

  return (
    <Sheet open={open} onClose={onClose} title="Add exercise">
      <div className="space-y-4">
        <TextInput aria-label="Search exercises" placeholder="Search exercises" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5" role="group" aria-label="Filter by muscle">
          <Chip selected={muscle === 'all'} onClick={() => setMuscle('all')}>All</Chip>
          {MUSCLES.map(m => <Chip key={m.id} selected={muscle === m.id} onClick={() => setMuscle(m.id)}>{m.label}</Chip>)}
        </div>
        <label className="flex items-center gap-2 text-sm min-h-11">
          <input type="checkbox" className="size-5 accent-[var(--c-accent)]" checked={homeOnly} onChange={e => setHomeOnly(e.target.checked)} />
          Home equipment only (bodyweight, dumbbells, rope)
        </label>
        <ul className="space-y-1.5">
          {list.map(e => (
            <li key={e.id}>
              <button type="button" onClick={() => pick({ ex: e.id, sets: [] })}
                className="press w-full text-left rounded-md border border-line bg-surface px-3 py-2.5 hover:bg-surface-2 min-h-11">
                <span className="block font-medium">{e.name}</span>
                <span className="block text-xs text-muted">{muscleLabel(e.primary)} · {e.equipment}{e.compound ? ' · compound' : ''}{e.unit === 'sec' ? ' · timed' : ''}</span>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="text-sm text-muted text-center py-4">No match. {allowCustom ? 'Add it as your own exercise below.' : 'Try another search.'}</li>}
        </ul>
        {allowCustom && (
          <div className="border-t border-line pt-4 space-y-3">
            {!custom ? <Button variant="secondary" block onClick={() => { setCustom(true); setName(query); }}>Add your own exercise</Button> : (
              <>
                <TextInput label="Exercise name" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
                <Select label="Main muscle" value={primary} onChange={e => setPrimary(e.target.value as MuscleId)}>
                  {MUSCLES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                </Select>
                <Button block disabled={!name.trim()} onClick={() => pick({ ex: customId(name), name: name.trim(), primary, sets: [] })}>Add {name.trim() || 'exercise'}</Button>
              </>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
