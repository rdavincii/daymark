import { useMemo, useState } from 'react';
import { Minus, TrendingDown, TrendingUp, Play } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card, Section } from '@/ui/Card';
import { Segmented } from '@/ui/Field';
import { cn } from '@/lib/cn';
import { addDays, formatDate } from '@/lib/dates';
import { startWorkout } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { EXERCISES, GROUP_LABEL, MUSCLES, MUSCLE_BY_ID, amount, fitsPlace, type MuscleId, type Place } from '@/lib/workout/catalog';
import { exerciseTrends, suggestProgression, type MuscleReport, type Trend } from '@/lib/workout/analysis';
import { BodyMap, describeMuscle, type MapMode } from './BodyMap';
import type { WorkoutData } from './workoutData';

const STATUS_TEXT = { none: 'None yet', low: 'Below range', good: 'In range', high: 'Above range' } as const;
const TREND_ICON: Record<Trend, typeof Minus> = { up: TrendingUp, down: TrendingDown, flat: Minus };
const TREND_TEXT: Record<Trend, string> = { up: 'Up on your recent average', down: 'Down on your recent average', flat: 'Steady' };

function VolumeBar({ r }: { r: MuscleReport }) {
  const [lo, hi] = r.target;
  const scale = hi * 1.3;
  return (
    <div className="relative h-2.5 rounded-full bg-surface-2 overflow-hidden" role="img" aria-label={`${r.weekSets} sets this week, usual range ${lo} to ${hi}`}>
      <div className="absolute inset-y-0 bg-accent-soft" style={{ left: `${(lo / scale) * 100}%`, width: `${((hi - lo) / scale) * 100}%` }} />
      <div className={cn('absolute inset-y-0 left-0 rounded-full', r.status === 'low' ? 'bg-warn' : 'bg-accent')} style={{ width: `${Math.min(100, (r.weekSets / scale) * 100)}%` }} />
    </div>
  );
}

function MuscleDetail({ id, data, place, onOpen }: { id: MuscleId; data: WorkoutData; place: Place; onOpen: (sessionId: string) => void }) {
  const { ctx, today, dateFormat } = useSettings();
  const r = data.analysis.muscles.find(m => m.id === id)!;
  const picks = useMemo(() => EXERCISES.filter(e => e.primary === id && fitsPlace(e, place)).sort((a, b) => Number(b.compound) - Number(a.compound)).slice(0, 4), [id, place]);
  const TrendIcon = TREND_ICON[r.trend];

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold">{r.label}</h3>
          <p className="text-sm text-muted">{GROUP_LABEL[r.group]} · usual range {r.target[0]}–{r.target[1]} sets a week</p>
        </div>
        <Button size="sm" icon={<Play size={16} />}
          onClick={() => onOpen(startWorkout(ctx, { title: `${r.label} focus`, exercises: picks.slice(0, 3).map(e => ({ ex: e.id, sets: [] })) }).id)}>Train</Button>
      </div>

      <BodyMap reports={[]} mode="volume" selected={null} only={[id]} className="max-w-[11rem]" />

      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-surface-2 py-2"><dt className="text-xs text-muted">This week</dt><dd className="font-display text-lg">{r.weekSets}</dd></div>
        <div className="rounded-md bg-surface-2 py-2"><dt className="text-xs text-muted">Last trained</dt><dd className="text-sm font-medium pt-1">{r.daysSince === null ? 'Never' : formatDate(addDays(today, -r.daysSince), dateFormat)}{r.daysSince !== null && r.daysSince > 0 ? <span className="block text-xs font-normal text-muted">{r.daysSince}d ago</span> : null}</dd></div>
        <div className="rounded-md bg-surface-2 py-2"><dt className="text-xs text-muted">Recovery</dt><dd className="text-sm font-medium pt-1">{r.daysSince === null ? '–' : r.readyInDays > 0 ? `${r.readyInDays}d to go` : 'Ready'}</dd></div>
      </dl>
      <p className="text-sm flex items-center gap-2 text-muted"><TrendIcon size={16} aria-hidden /> {TREND_TEXT[r.trend]} ({r.avgSets} sets a week before this one).</p>

      <div>
        <h4 className="text-sm font-semibold mb-2">Exercises and next target</h4>
        <ul className="space-y-2">
          {picks.map(e => {
            const s = suggestProgression(e.id, data.sessions, today, r.weekSets, data.plan);
            return (
              <li key={e.id} className="rounded-md border border-line px-3 py-2">
                <p className="font-medium text-sm">{e.name}</p>
                <p className="text-xs text-muted">{s.tag === 'start' ? `Start with 3 sets of ${e.reps[0]}–${amount(e.reps[1], e.unit)}` : `${s.headline} · ${s.sets} × ${amount(s.reps, s.unit)}${s.kg > 0 ? ` at ${s.kg} kg` : ''}`}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

export function BodyTab({ data, place, onOpen }: { data: WorkoutData; place: Place; onOpen: (sessionId: string) => void }) {
  const [mode, setMode] = useState<MapMode>('volume');
  const [selected, setSelected] = useState<MuscleId | null>(null);
  const { analysis } = data;
  const { today } = useSettings();
  const trends = useMemo(() => exerciseTrends(data.sessions, today).slice(0, 6), [data.sessions, today]);

  return (
    <div className="space-y-5">
      <Segmented label="Map shows" value={mode} onChange={setMode} options={[{ value: 'volume', label: 'Weekly volume' }, { value: 'recovery', label: 'Recovery' }]} />
      <BodyMap reports={analysis.muscles} mode={mode} selected={selected} onSelect={setSelected} />
      <p className="text-xs text-muted text-center -mt-2">
        {mode === 'volume' ? 'Darker means more sets in the last 7 days. Amber is below the usual range.' : 'Green is ready to train. Amber is still recovering.'} Tap a muscle for details.
      </p>

      {selected && <MuscleDetail key={selected} id={selected} data={data} place={place} onOpen={onOpen} />}

      <Section title="What the numbers say">
        <ul className="space-y-2">
          {analysis.insights.map(i => (
            <li key={i.id} className={cn('rounded-md px-3 py-2.5 text-sm border',
              i.level === 'warn' ? 'bg-warn-soft text-warn border-warn/30' : i.level === 'good' ? 'bg-accent-soft text-accent border-accent/20' : 'bg-surface text-ink border-line')}>{i.text}</li>
          ))}
        </ul>
      </Section>

      <Section title="Every muscle, last 7 days">
        <Card className="divide-y divide-line">
          {MUSCLES.map(m => {
            const r = analysis.muscles.find(x => x.id === m.id)!;
            const TrendIcon = TREND_ICON[r.trend];
            return (
              <button key={m.id} type="button" onClick={() => setSelected(m.id)} aria-label={describeMuscle(r, 'volume')}
                className={cn('press w-full text-left px-3 py-2.5 space-y-1.5 hover:bg-surface-2 first:rounded-t-lg last:rounded-b-lg', selected === m.id && 'bg-accent-soft')}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{MUSCLE_BY_ID[m.id].label}</span>
                  <span className="text-muted flex items-center gap-1.5">{r.weekSets} / {r.target[0]}–{r.target[1]} · {STATUS_TEXT[r.status]} <TrendIcon size={14} aria-label={TREND_TEXT[r.trend]} /></span>
                </div>
                <VolumeBar r={r} />
                {r.neglected && <p className="text-xs text-warn">Not trained for 14+ days</p>}
              </button>
            );
          })}
        </Card>
      </Section>

      {trends.length > 0 && (
        <Section title="Strength trend">
          <Card className="divide-y divide-line">
            {trends.map(t => (
              <div key={t.ex} className="px-3 py-2.5 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium truncate">{t.name}</p>
                  <p className="text-xs text-muted">Estimated best single lift {t.latest} kg · {t.sessions} sessions{t.stalled ? ' · plateau' : ''}</p>
                </div>
                <span className={cn('font-display shrink-0', (t.changePct ?? 0) < 0 ? 'text-warn' : 'text-accent')}>{t.changePct === null ? '–' : `${t.changePct > 0 ? '+' : ''}${t.changePct}%`}</span>
              </div>
            ))}
          </Card>
          <p className="text-xs text-muted px-1">Estimated from your sets with the Epley formula. Treat it as a trend, not a test result.</p>
        </Section>
      )}
    </div>
  );
}
