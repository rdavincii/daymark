import { useEffect, useRef, useState } from 'react';
import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * The big round tick. Responds on press, draws the check with a small spring, and gives a tiny
 * haptic tap where the device supports it (not iPhone Safari). Honours reduced-motion via CSS.
 */
export function HabitCheck({ state, label, onToggle, disabled, color }: {
  state: 'done' | 'skipped' | 'progress' | 'open'; label: string; onToggle: () => void; disabled?: boolean; color?: string | null;
}) {
  const prev = useRef(state);
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (prev.current !== 'done' && state === 'done') {
      setPop(true);
      const t = setTimeout(() => setPop(false), 450);
      prev.current = state;
      return () => clearTimeout(t);
    }
    prev.current = state;
  }, [state]);

  const done = state === 'done';
  const style = done && color ? { backgroundColor: color, borderColor: color } : undefined;
  return (
    <button
      type="button" role="checkbox" aria-checked={done ? true : state === 'progress' ? 'mixed' : false} aria-label={label}
      disabled={disabled}
      onClick={() => { try { navigator.vibrate?.(done ? 6 : 12); } catch { /* unsupported */ } onToggle(); }}
      className={cn(
        'press relative shrink-0 size-12 rounded-full border-2 grid place-items-center transition-colors disabled:opacity-40',
        done ? 'bg-accent border-accent text-accent-ink' : state === 'skipped' ? 'border-line-strong text-muted bg-surface-2'
          : state === 'progress' ? 'border-accent text-accent bg-accent-soft' : 'border-line-strong text-transparent hover:border-accent',
        pop && 'dm-pop',
      )}
      style={style}
    >
      {pop && <span className="dm-burst absolute inset-0 rounded-full border-2 border-accent pointer-events-none" aria-hidden />}
      {done && <Check key="c" size={24} strokeWidth={3} className="dm-check" aria-hidden />}
      {state === 'skipped' && <Minus size={22} aria-hidden />}
      {state === 'progress' && <span className="size-2.5 rounded-full bg-accent" aria-hidden />}
    </button>
  );
}
