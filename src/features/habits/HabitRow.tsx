import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Flame, MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Icon } from '@/ui/Icon';
import { IconButton } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Field';
import { useSettings } from '@/data/settings';
import { clearCompletion, logHabitValue, skipHabit, toggleHabit } from '@/data/actions';
import type { Habit } from '@/types/db';
import type { LocalDate } from '@/lib/dates';
import { HabitCheck } from './HabitCheck';
import { WeekDots } from './WeekDots';
import { habitStreak, habitToday, weekStates, type HabitCompletionMap } from './habitData';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

export function HabitRow({ habit, map, date, showDots = false }: { habit: Habit; map: HabitCompletionMap; date?: LocalDate; showDots?: boolean }) {
  const { ctx, today, weekStart } = useSettings();
  const day = date ?? today;
  const t = habitToday(habit, map, day, today, weekStart);
  const streak = habitStreak(habit, map, today, weekStart);
  const [menu, setMenu] = useState(false);
  const [amount, setAmount] = useState('');

  const checkState = t.state === 'done' ? 'done' : t.state === 'skipped' ? 'skipped' : t.state === 'progress' ? 'progress' : 'open';
  const numeric = habit.target_value != null;
  const unit = habit.target_unit ? ` ${habit.target_unit}` : '';

  let sub: string;
  if (numeric) sub = `${fmt(t.value ?? 0)} / ${fmt(habit.target_value!)}${unit}`;
  else if (habit.frequency_type === 'weekly_target') sub = `${t.weekDone ?? 0} of ${habit.weekly_target} this week`;
  else if (t.state === 'skipped') sub = 'Skipped today';
  else sub = streak.current > 0 ? `${streak.current}-${streak.unit === 'weeks' ? 'week' : 'day'} streak` : 'Start a streak';

  const label = `${habit.name}, ${checkState === 'done' ? 'done' : checkState === 'skipped' ? 'skipped' : 'not done'}. Tap to ${checkState === 'done' ? 'undo' : 'mark done'}.`;

  return (
    <li className="flex items-center gap-3 bg-surface border border-line rounded-lg shadow-card pl-3 pr-1 py-2.5">
      <HabitCheck state={checkState} label={label} color={habit.color} onToggle={() => toggleHabit(ctx, habit, day)} />
      <Link to={`/habits/${habit.id}`} className="flex-1 min-w-0 flex items-center gap-3 py-1 rounded-md">
        <span className="size-9 rounded-md grid place-items-center shrink-0 bg-accent-soft text-accent" style={habit.color ? { color: habit.color } : undefined}>
          <Icon name={habit.icon} size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block font-medium leading-snug line-clamp-2 break-words transition-colors', t.state === 'done' && 'text-muted line-through decoration-1')}>{habit.name}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted mt-0.5">
            {streak.current >= 3 && !numeric && habit.frequency_type !== 'weekly_target' && <Flame size={13} className="text-accent shrink-0" aria-hidden />}
            <span className="truncate">{sub}</span>
          </span>
          {showDots && <WeekDots days={weekStates(habit, map, today, weekStart)} today={today} className="mt-2" />}
        </span>
      </Link>
      <IconButton label={`More options for ${habit.name}`} onClick={() => { setAmount(t.value != null ? String(t.value) : ''); setMenu(true); }}><MoreHorizontal size={20} /></IconButton>

      <Sheet open={menu} onClose={() => setMenu(false)} title={habit.name}>
        <div className="space-y-3">
          {numeric && (
            <form className="flex gap-2 items-end" onSubmit={e => {
              e.preventDefault();
              const n = Number(amount.replace(',', '.'));
              if (Number.isFinite(n) && n >= 0) { logHabitValue(ctx, habit, day, n); setMenu(false); }
            }}>
              <div className="flex-1"><TextInput label={`How much${habit.target_unit ? ` (${habit.target_unit})` : ''}?`} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} autoFocus /></div>
              <Button type="submit">Save</Button>
            </form>
          )}
          <Button block variant="secondary" onClick={() => { skipHabit(ctx, habit, day); setMenu(false); }}>Skip {day === today ? 'today' : 'this day'} (keeps your streak)</Button>
          {(t.completion) && <Button block variant="secondary" onClick={() => { clearCompletion(ctx, habit.id, day); setMenu(false); }}>Clear this day</Button>}
          <Link to={`/habits/${habit.id}`} className="press flex min-h-11 items-center justify-center rounded-md border border-line-strong font-medium" onClick={() => setMenu(false)}>Open history and details</Link>
        </div>
      </Sheet>
    </li>
  );
}
