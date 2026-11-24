import { Droplets, Minus, Plus } from 'lucide-react';
import { Button, IconButton } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { createHabit, logHabitValue } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import type { HabitData } from '@/features/habits/habitData';

export const WATER = /water|hydrat/i;
/** A glass in the habit's own unit; other units are left to the normal habit row. */
const STEP: Record<string, number> = { L: 0.25, ml: 250 };
const round = (n: number) => Math.round(n * 100) / 100;


const TOP = 14, H = 110;   // inner height of the glass in SVG units

/** A glass that fills with moving water. The level eases to the new height; waves and bubbles stop under reduced motion. */
export function Glass({ fraction, label }: { fraction: number; label: string }) {
  const f = Math.max(0, Math.min(1, fraction));
  const lift = (1 - f) * H + (f === 0 ? 14 : 0);   // empty means no sliver of wave showing
  const fillBox = { transformBox: 'fill-box' } as const;
  return (
    <svg viewBox="0 0 100 140" className="w-24 shrink-0" role="img" aria-label={label}>
      <defs>
        <clipPath id="dm-glass"><path d="M20 12 H80 L73 122 Q72 130 64 130 H36 Q28 130 27 122 Z" /></clipPath>
        <linearGradient id="dm-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7dd3fc" /><stop offset="1" stopColor="#0284c7" /></linearGradient>
      </defs>
      <path d="M20 12 H80 L73 122 Q72 130 64 130 H36 Q28 130 27 122 Z" fill="var(--c-surface)" opacity="0.6" />
      <g clipPath="url(#dm-glass)">
        <g className="dm-water-level" style={{ transform: `translateY(${lift}px)` }}>
          <g transform={`translate(0 ${TOP})`}>
            <g className="dm-wave-slow" style={fillBox} opacity="0.55"><path d="M0 4 Q25 -3 50 4 T100 4 T150 4 T200 4 V130 H0 Z" fill="#38bdf8" /></g>
            <g className="dm-wave" style={fillBox}><path d="M0 6 Q25 0 50 6 T100 6 T150 6 T200 6 V130 H0 Z" fill="url(#dm-water)" /></g>
            {f > 0.12 && [[38, 0], [55, 1.1], [64, 2.1]].map(([x, d]) => <circle key={x} className="dm-bubble" cx={x} cy={H - 6} r="1.8" fill="#fff" opacity="0" style={{ animationDelay: `${d}s` }} />)}
          </g>
        </g>
      </g>
      <path d="M20 12 H80 L73 122 Q72 130 64 130 H36 Q28 130 27 122 Z" fill="none" stroke="var(--c-line-strong)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M26 20 L31 112" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.55" />
      {[0.25, 0.5, 0.75].map(t => <line key={t} x1="74" x2={t === 0.5 ? 66 : 69} y1={TOP + H * (1 - t)} y2={TOP + H * (1 - t)} stroke="var(--c-line-strong)" strokeWidth="1.2" opacity="0.7" />)}
    </svg>
  );
}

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
    <Card className="p-4 flex items-center gap-4">
      <Glass fraction={value / target} label={`${value} of ${target} ${unit} of water today`} />
      <div className="flex-1 min-w-0 space-y-3">
        <div>
          <p className="font-semibold flex items-center gap-2"><Droplets size={16} className="text-accent" aria-hidden /> Water</p>
          <p className="text-sm text-muted"><span className="font-display text-xl text-ink">{value}</span> / {target} {unit}{reached ? ' · goal reached' : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <IconButton label={`Remove ${step} ${unit}`} variant="secondary" disabled={value <= 0} onClick={() => set(value - step)}><Minus size={18} /></IconButton>
          <Button block icon={<Plus size={18} />} onClick={() => set(value + step)}>Add {step} {unit}</Button>
        </div>
      </div>
    </Card>
  );
}
