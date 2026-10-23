import { Cloud, CloudRain, CloudSun, Sparkles, Sun, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/** A gentle five-step scale using weather, not faces. Labels are always shown; colour never carries meaning alone. */
export const MOODS: { value: number; label: string; Icon: LucideIcon }[] = [
  { value: 1, label: 'Rough', Icon: CloudRain },
  { value: 2, label: 'Low', Icon: Cloud },
  { value: 3, label: 'Okay', Icon: CloudSun },
  { value: 4, label: 'Good', Icon: Sun },
  { value: 5, label: 'Great', Icon: Sparkles },
];
export const moodLabel = (v: number | null | undefined) => MOODS.find(m => m.value === v)?.label ?? '';

export function MoodPicker({ value, onChange, label = 'How are you feeling?' }: { value: number | null; onChange: (v: number | null) => void; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-2">
      {MOODS.map(({ value: v, label: l, Icon }) => {
        const on = value === v;
        return (
          <button key={v} type="button" role="radio" aria-checked={on} onClick={() => onChange(on ? null : v)}
            className={cn('press flex flex-col items-center gap-1 rounded-md py-2.5 border text-xs font-medium min-h-16',
              on ? 'bg-accent text-accent-ink border-accent' : 'bg-surface text-ink border-line-strong hover:bg-surface-2')}>
            <Icon size={22} aria-hidden /><span>{l}</span>
          </button>
        );
      })}
    </div>
  );
}

export function MoodIcon({ value, size = 18, className }: { value: number | null | undefined; size?: number; className?: string }) {
  const m = MOODS.find(x => x.value === value);
  if (!m) return null;
  return <m.Icon size={size} className={className} aria-label={m.label} />;
}
