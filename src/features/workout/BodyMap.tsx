import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { MuscleReport } from '@/lib/workout/analysis';
import type { MuscleId } from '@/lib/workout/catalog';

export type MapMode = 'volume' | 'recovery';

/** Colour is only a hint: every muscle also has a text label and status in the list under the map. */
export function muscleFill(r: MuscleReport | undefined, mode: MapMode): string {
  if (!r) return 'var(--c-surface)';
  if (mode === 'recovery') {
    if (r.daysSince === null) return 'var(--c-surface)';
    return r.readyInDays > 0
      ? 'color-mix(in srgb, var(--c-warn) 65%, var(--c-surface))'
      : 'color-mix(in srgb, var(--c-accent) 60%, var(--c-surface))';
  }
  switch (r.status) {
    case 'none': return 'var(--c-surface)';
    case 'low': return 'color-mix(in srgb, var(--c-warn) 40%, var(--c-surface))';
    case 'good': return 'color-mix(in srgb, var(--c-accent) 65%, var(--c-surface))';
    case 'high': return 'var(--c-accent)';
  }
}

export const describeMuscle = (r: MuscleReport, mode: MapMode) =>
  mode === 'recovery'
    ? `${r.label}: ${r.daysSince === null ? 'not trained yet' : r.readyInDays > 0 ? `recovering, ready in ${r.readyInDays} day${r.readyInDays === 1 ? '' : 's'}` : 'ready'}`
    : `${r.label}: ${r.weekSets} sets this week, ${r.status === 'none' ? 'none yet' : r.status}`;

/** Draws a shape and its mirror image, so only the left half of the body is written out. */
function Pair({ children }: { children: ReactNode }) {
  return <><g>{children}</g><g transform="matrix(-1 0 0 1 200 0)">{children}</g></>;
}

/** A tappable muscle: one focusable button for the whole muscle (both sides). */
function Region({ id, report, mode, selected, onSelect, fill, children }: {
  id: MuscleId; report: MuscleReport | undefined; mode: MapMode; selected: boolean; onSelect?: (id: MuscleId) => void; fill: string; children: ReactNode;
}) {
  const style = { fill, stroke: selected ? 'var(--c-ink)' : 'var(--c-line-strong)', strokeWidth: selected ? 2.2 : 0.8, strokeLinejoin: 'round' as const };
  // Without onSelect (the small single-muscle figures) the muscle is just a picture, not a button.
  if (!onSelect) return <g style={style} aria-hidden="true">{children}</g>;
  return (
    <g
      role="button" tabIndex={0} aria-pressed={selected} aria-label={report ? describeMuscle(report, mode) : id}
      className="cursor-pointer outline-none focus-visible:[&>*]:stroke-[2.5]"
      style={style}
      onClick={() => onSelect(id)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } }}
    >{children}</g>
  );
}

/** Neutral body outline shared by both views. */
function Silhouette() {
  return (
    <g style={{ fill: 'var(--c-line)' }} aria-hidden="true">
      <circle cx="100" cy="28" r="17" />
      <rect x="91" y="42" width="18" height="20" rx="4" />
      <path d="M72 66 Q100 56 128 66 L138 90 Q134 140 126 172 Q124 192 122 206 L78 206 Q76 192 74 172 Q66 140 62 90 Z" />
      <Pair><path d="M62 74 Q46 82 45 108 L38 192 Q38 208 45 214 Q55 216 57 205 L63 150 Q67 118 71 96 Z" /></Pair>
      <Pair><path d="M77 198 L99 198 L98 296 L96 394 L83 394 L80 296 Z" /></Pair>
    </g>
  );
}

interface Props {
  reports: readonly MuscleReport[]; mode: MapMode; selected: MuscleId | null;
  onSelect?: (id: MuscleId) => void;
  /** Show only this muscle highlighted, ignoring the reports (used for a "what does this train?" picture). */
  only?: readonly MuscleId[];
  className?: string;
}

export function BodyMap({ reports, mode, selected, onSelect, only, className }: Props) {
  const by = new Map(reports.map(r => [r.id, r]));
  const R = (id: MuscleId, children: ReactNode) => (
    <Region id={id} report={by.get(id)} mode={mode} selected={selected === id} onSelect={onSelect}
      fill={only ? (only.includes(id) ? 'var(--c-accent)' : 'var(--c-surface)') : muscleFill(by.get(id), mode)}>{children}</Region>
  );
  const arm = 'rotate(7 56 112)';

  return (
    <div className={cn('grid grid-cols-2 gap-2 sm:gap-6 mx-auto', className ?? 'max-w-md')}>
      {(['Front', 'Back'] as const).map(side => (
        <figure key={side} className="m-0">
          <svg viewBox="0 0 200 410" className="w-full h-auto" role="group" aria-label={`${side} view of the body`}>
            <Silhouette />
            {side === 'Front' ? (
              <>
                {R('traps', <Pair><path d="M91 60 L76 70 L90 77 Z" /></Pair>)}
                {R('shoulders', <Pair><ellipse cx="62" cy="85" rx="11" ry="13" /></Pair>)}
                {R('chest', <Pair><path d="M98 79 C88 74 76 76 70 87 C66 99 76 115 98 115 Z" /></Pair>)}
                {R('biceps', <Pair><ellipse cx="56" cy="112" rx="7.5" ry="19" transform={arm} /></Pair>)}
                {R('forearms', <Pair><ellipse cx="48" cy="176" rx="6.5" ry="26" transform="rotate(7 48 176)" /></Pair>)}
                {R('abs', <rect x="89" y="119" width="22" height="72" rx="7" />)}
                {R('obliques', <Pair><path d="M86 121 L76 127 Q72 157 80 191 L87 191 Z" /></Pair>)}
                {R('quads', <Pair><path d="M97 205 Q84 207 80 227 Q78 262 84 293 L97 293 Z" /></Pair>)}
                {R('calves', <Pair><path d="M96 301 Q86 305 84 331 Q84 360 88 381 L96 381 Z" /></Pair>)}
              </>
            ) : (
              <>
                {R('lats', <Pair><path d="M83 101 Q70 118 76 146 Q82 168 92 178 L98 172 L98 138 L88 120 Z" /></Pair>)}
                {R('upper_back', <Pair><path d="M99 103 L86 97 Q80 112 88 129 L99 135 Z" /></Pair>)}
                {R('traps', <Pair><path d="M100 60 L76 72 L90 91 L100 100 Z" /></Pair>)}
                {R('rear_delts', <Pair><ellipse cx="62" cy="85" rx="11" ry="12" /></Pair>)}
                {R('triceps', <Pair><ellipse cx="56" cy="112" rx="7.5" ry="19" transform={arm} /></Pair>)}
                {R('forearms', <Pair><ellipse cx="48" cy="176" rx="6.5" ry="26" transform="rotate(7 48 176)" /></Pair>)}
                {R('lower_back', <Pair><path d="M98 142 L90 148 L88 192 L98 198 Z" /></Pair>)}
                {R('glutes', <Pair><ellipse cx="88" cy="216" rx="14" ry="16" /></Pair>)}
                {R('hamstrings', <Pair><path d="M98 234 Q84 234 80 250 Q78 272 84 295 L97 295 Z" /></Pair>)}
                {R('calves', <Pair><path d="M96 301 Q86 305 84 331 Q84 360 88 381 L96 381 Z" /></Pair>)}
              </>
            )}
          </svg>
          <figcaption className={cn('text-center text-xs font-medium text-muted -mt-1')}>{side}</figcaption>
        </figure>
      ))}
    </div>
  );
}
