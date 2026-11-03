import { cn } from '@/lib/cn';
import type { DayState } from '@/lib/streaks';
import { STATE_LABEL } from './habitData';
import { formatDate, type LocalDate } from '@/lib/dates';

const CLASS: Record<DayState, string> = {
  done: 'bg-accent border-accent', skipped: 'bg-surface-2 border-line-strong', progress: 'bg-accent-soft border-accent',
  missed: 'bg-transparent border-line-strong', pending: 'bg-transparent border-accent', upcoming: 'bg-transparent border-line', off: 'bg-line border-transparent opacity-60',
};

/** Seven small dots for the week. Shape/fill differ by state, and each carries a text label for screen readers. */
export function WeekDots({ days, today, className }: { days: { date: LocalDate; state: DayState }[]; today: LocalDate; className?: string }) {
  return (
    <ul className={cn('flex gap-2', className)} aria-label="This week">
      {days.map(d => (
        <li key={d.date} className={cn('size-3 rounded-full border transition-colors duration-200', CLASS[d.state], d.date === today && 'ring-2 ring-accent/30 ring-offset-1 ring-offset-surface')}
          title={`${formatDate(d.date)}: ${STATE_LABEL[d.state]}`}>
          <span className="sr-only">{formatDate(d.date)}: {STATE_LABEL[d.state]}</span>
        </li>
      ))}
    </ul>
  );
}
