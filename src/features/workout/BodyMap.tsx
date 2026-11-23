import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { MuscleReport } from '@/lib/workout/analysis';
import type { MuscleId } from '@/lib/workout/catalog';
import { BACK, BODY, FRONT, HEAD } from './bodyShapes';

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
    <g style={{ fill: 'var(--c-line)', stroke: 'var(--c-line-strong)', strokeWidth: 0.8, strokeLinejoin: 'round' }} aria-hidden="true">
      <ellipse {...HEAD} />
      <Pair><path d={BODY} /></Pair>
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

  return (
    <div className={cn('grid grid-cols-2 gap-2 sm:gap-6 mx-auto', className ?? 'max-w-md')}>
      {(['Front', 'Back'] as const).map(side => (
        <figure key={side} className="m-0">
          <svg viewBox="0 0 200 410" className="w-full h-auto" role="group" aria-label={`${side} view of the body`}>
            <Silhouette />
            {(side === 'Front' ? FRONT : BACK).map(m => <Fragment key={m.id}>{R(m.id, <Pair><path d={m.d} />{m.detail && <path d={m.detail} fill="none" strokeWidth={0.6} opacity={0.55} />}</Pair>)}</Fragment>)}
          </svg>
          <figcaption className={cn('text-center text-xs font-medium text-muted -mt-1')}>{side}</figcaption>
        </figure>
      ))}
    </div>
  );
}
