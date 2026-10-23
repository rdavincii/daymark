import { useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { cn } from '@/lib/cn';
import { createHabit } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import { STARTER_HABITS } from './starters';
import { describeSchedule } from './habitData';
import type { Habit } from '@/types/db';

/** Example habits for first-time users. They are NOT saved until the user adds them. */
export function StarterPicker({ onDone }: { onDone?: () => void }) {
  const { ctx } = useSettings();
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);

  function add() {
    for (const s of STARTER_HABITS.filter(s => picked.includes(s.id))) createHabit(ctx, s);
    toast(`Added ${picked.length} habit${picked.length === 1 ? '' : 's'}`, { kind: 'success' });
    onDone?.();
  }

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted px-1">Examples to start from (not saved until you add them)</p>
      <ul className="grid gap-2">
        {STARTER_HABITS.map(s => {
          const on = picked.includes(s.id);
          return (
            <li key={s.id}>
              <button type="button" aria-pressed={on} onClick={() => toggle(s.id)}
                className={cn('press w-full flex items-center gap-3 text-left rounded-lg border border-dashed px-3 py-2.5 min-h-14', on ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface')}>
                <span className="size-9 rounded-md grid place-items-center bg-accent-soft text-accent"><Icon name={s.icon} size={18} /></span>
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate">{s.name}</span>
                  <span className="block text-xs text-muted">{describeSchedule({ ...s, weekdays: s.weekdays ?? [], weekly_target: s.weekly_target ?? null } as Habit)}</span>
                </span>
                <span className={cn('size-6 rounded-full border-2 grid place-items-center', on ? 'bg-accent border-accent text-accent-ink' : 'border-line-strong')}>{on && <Check size={14} strokeWidth={3} />}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Button block disabled={picked.length === 0} onClick={add}>{picked.length ? `Add ${picked.length} habit${picked.length === 1 ? '' : 's'}` : 'Choose one or more'}</Button>
    </div>
  );
}
