import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { growth, speciesFor, type Species } from '@/lib/garden';
import { useSettings } from '@/data/settings';
import type { Habit } from '@/types/db';
import type { HabitData } from './habitData';

/** One flower in a pot, drawn for its growth stage 0 (seed) to 5 (full bloom). */
export function Flower({ stage, species, glow }: { stage: number; species: Species; glow?: boolean }) {
  const base = 60, height = [0, 12, 24, 34, 40, 46][stage]!;
  const top = base - height;
  const r = stage === 4 ? 8 : 11;
  const leaf = (y: number, side: 1 | -1, s: number) => <path key={`${y}${side}`} d={`M30 ${y} q${side * 11 * s} ${-8 * s} ${side * 15 * s} ${-2 * s} q${-side * 4 * s} ${9 * s} ${-side * 15 * s} ${2 * s} z`} fill="#4ade80" stroke="#15803d" strokeWidth="0.6" />;
  return (
    <svg viewBox="0 -8 60 92" className="w-full h-auto" aria-hidden="true">
      {glow && <circle cx="30" cy={Math.max(top, 28)} r="22" fill={species.petal} opacity="0.18" />}
      {stage >= 1 && <path d={`M30 ${base} L30 ${top}`} stroke="#15803d" strokeWidth="2.4" strokeLinecap="round" />}
      {stage === 1 && <>{leaf(base - 6, 1, 0.55)}{leaf(base - 8, -1, 0.55)}</>}
      {stage >= 2 && <>{leaf(base - 10, 1, 0.9)}{leaf(base - 14, -1, 0.9)}</>}
      {stage >= 3 && <>{leaf(base - 22, 1, 0.8)}{leaf(base - 26, -1, 0.8)}</>}
      {stage === 3 && <ellipse cx="30" cy={top - 4} rx="5" ry="7" fill={species.petal} stroke="#15803d" strokeWidth="0.6" />}
      {stage >= 4 && (
        <g transform={`translate(30 ${top})`}>
          {Array.from({ length: species.petals }, (_, i) => <ellipse key={i} cx="0" cy={-r * 0.8} rx={r * 0.38} ry={r * 0.7} fill={species.petal} stroke="rgba(0,0,0,.18)" strokeWidth="0.5" transform={`rotate(${(360 / species.petals) * i})`} />)}
          <circle r={r * 0.38} fill={species.center} />
          {stage === 5 && <><circle cx="14" cy="-14" r="1.4" fill="#fde047" /><circle cx="-15" cy="-6" r="1.1" fill="#fde047" /></>}
        </g>
      )}
      {stage === 0 && <ellipse cx="30" cy={base - 2} rx="4" ry="2.4" fill="#78350f" />}
      <path d="M14 60 H46 L42 80 Q41 83 38 83 H22 Q19 83 18 80 Z" fill="#c2410c" />
      <rect x="12" y="58" width="36" height="6" rx="2" fill="#ea580c" />
      <ellipse cx="30" cy="61" rx="15" ry="2.2" fill="#78350f" />
      {stage === 0 && <ellipse cx="30" cy="59.5" rx="4" ry="2" fill="#a16207" />}
    </svg>
  );
}

function days(h: Habit, data: HabitData, today: string): number {
  let n = 0;
  for (const [d, c] of data.mapFor(h.id)) if (c.status === 'done' && d <= today) n++;
  return n;
}

/** Every active habit as a flower. Each flower grows with the days that habit was done. */
export function Garden({ data, compact }: { data: HabitData; compact?: boolean }) {
  const { today } = useSettings();
  if (data.active.length === 0) return null;
  return (
    <ul className={cn(compact ? 'flex gap-3 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1' : 'grid grid-cols-3 sm:grid-cols-4 gap-3')} aria-label="Your habit garden">
      {data.active.map(h => {
        const g = growth(days(h, data, today));
        const sp = speciesFor(h.id);
        const doneToday = data.mapFor(h.id).get(today)?.status === 'done';
        return (
          <li key={h.id} className={cn(compact && 'w-[5.5rem] shrink-0')}>
            <Link to={`/habits/${h.id}`} className="press block text-center rounded-lg px-1 pt-1 pb-2 hover:bg-surface-2"
              aria-label={`${h.name}: ${sp.name}, ${g.name.toLowerCase()}, ${g.days} ${g.days === 1 ? 'day' : 'days'} done${doneToday ? ', done today' : ''}`}>
              <div className="mx-auto w-16"><Flower stage={g.stage} species={sp} glow={doneToday} /></div>
              <p className="text-xs font-medium truncate">{h.name}</p>
              <p className="text-[11px] text-muted truncate">{g.name}{g.toNext ? ` · ${g.toNext} to ${g.nextName!.toLowerCase()}` : ''}</p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
