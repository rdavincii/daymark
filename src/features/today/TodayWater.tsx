import { Droplets, Minus, Plus } from 'lucide-react';
import { Button, IconButton } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { createHabit, logHabitValue } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import type { HabitData } from '@/features/habits/habitData';

const WATER = /water|hydrat/i;
/** A glass in the habit's own unit; other units are left to the normal habit row. */
const STEP: Record<string, number> = { L: 0.25, ml: 250 };
const round = (n: number) => Math.round(n * 100) / 100;

/** Quick water log on Today. It writes the water habit's value, so reaching the target ticks it like any numeric habit. */
export function TodayWater({ data }: { data: HabitData }) {
  const { ctx, today } = useSettings();
  const habit = data.active.find(h => WATER.test(h.name) && h.target_value && h.target_unit && STEP[h.target_unit]);

  if (!habit) {
    if (data.active.some(h => WATER.test(h.name))) return null;   // they have one we can't step (cups, say): its habit row handles it
    return (
      <Card className="p-4 flex items-center justify-between gap-3">
        <div className="min-w-0"><p className="font-semibold flex items-center gap-2"><Droplets size={16} className="text-accent" aria-hidden /> Water</p><p className="text-sm text-muted">Log glasses through the day; it ticks itself at 2 L.</p></div>
        <Button variant="secondary" onClick={() => { createHabit(ctx, { name: 'Drink water', category: 'health', icon: 'droplets', frequency_type: 'daily', target_value: 2, target_unit: 'L' }); toast('Water habit added', { kind: 'success' }); }}>Track water</Button>
      </Card>
    );
  }

  const unit = habit.target_unit!, step = STEP[unit]!, target = habit.target_value!;
  const value = data.mapFor(habit.id).get(today)?.value ?? 0;
  const set = (v: number) => logHabitValue(ctx, habit, today, Math.max(0, round(v)));
  const reached = value >= target;

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold flex items-center gap-2"><Droplets size={16} className="text-accent" aria-hidden /> Water</p>
        <p className="text-sm text-muted"><span className="font-display text-lg text-ink">{value}</span> / {target} {unit}{reached ? ' · done' : ''}</p>
      </div>
      <div className="h-2 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-label="Water today" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(value, target)}>
        <div className="h-full bg-accent rounded-full" style={{ width: `${Math.min(100, (value / target) * 100)}%` }} />
      </div>
      <div className="flex items-center gap-2">
        <IconButton label={`Remove ${step} ${unit}`} variant="secondary" disabled={value <= 0} onClick={() => set(value - step)}><Minus size={18} /></IconButton>
        <Button block icon={<Plus size={18} />} onClick={() => set(value + step)}>Add {step} {unit}</Button>
        <Button variant="secondary" onClick={() => set(value + step * 2)}>+{round(step * 2)}</Button>
      </div>
    </Card>
  );
}
