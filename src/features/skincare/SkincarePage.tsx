import { useState } from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card, Section } from '@/ui/Card';
import { Chip, Segmented } from '@/ui/Field';
import { cn } from '@/lib/cn';
import { weekdayName, weekdayOf } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { ensureSkincareHabits, logSkincare, setSkincare } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { ACTIVE_NAME, EXPERIENCES, SKINS, nextExperience, retinolNights, routine, weekRotation, nightActive, type Active, type Experience, type Skin } from '@/lib/skincare';
import { useSkincare } from './skincareData';

const SHORT: Record<Active, string> = { vitamin_c: 'Vit C', niacinamide: 'Niac', retinol: 'Retin' };

const GUIDE: { name: string; when: string; how: string; pairing: string }[] = [
  { name: 'Vitamin C', when: 'Morning', how: 'L-ascorbic acid 10–15% to start, up to 20%. Under sunscreen.', pairing: 'Pairs well with sunscreen and niacinamide. Keep retinol for the evening.' },
  { name: 'Niacinamide', when: 'Morning or night, any day', how: '4–5% is enough for most skin; up to 10% if tolerated.', pairing: 'Gets along with almost everything. Use it on retinol-free nights to calm skin.' },
  { name: 'Retinol', when: 'Night only', how: '0.1–0.3% to start. Pea-sized, dry skin, moisturise after.', pairing: 'Not with AHA/BHA or benzoyl peroxide the same night. Sunscreen the next morning.' },
];

function Setup({ onSave, initial }: { onSave: (skin: Skin, exp: Experience) => void; initial?: { skin: Skin; experience: Experience } }) {
  const [skin, setSkin] = useState<Skin>(initial?.skin ?? 'normal');
  const [exp, setExp] = useState<Experience>(initial?.experience ?? 'new');
  return (
    <Card className="p-4 space-y-4">
      <div role="group" aria-label="Skin type" className="space-y-2">
        <p className="text-sm font-medium">Your skin type</p>
        <div className="flex flex-wrap gap-2">{SKINS.map(s => <Chip key={s.value} selected={skin === s.value} onClick={() => setSkin(s.value)}>{s.label}</Chip>)}</div>
      </div>
      <div role="group" aria-label="Retinol experience" className="space-y-2">
        <p className="text-sm font-medium">Experience with retinol</p>
        <div className="space-y-2">{EXPERIENCES.map(e => (
          <button key={e.value} type="button" aria-pressed={exp === e.value} onClick={() => setExp(e.value)}
            className={cn('press w-full text-left rounded-md border px-3 py-2', exp === e.value ? 'border-accent bg-accent-soft' : 'border-line')}>
            <span className="block text-sm font-medium">{e.label}</span><span className="block text-xs text-muted">{e.hint}</span>
          </button>))}
        </div>
      </div>
      <Button block onClick={() => onSave(skin, exp)}>{initial ? 'Save changes' : 'Start my routine'}</Button>
    </Card>
  );
}

export default function SkincarePage() {
  const { ctx, today, minutesNow } = useSettings();
  const s = useSkincare();
  const [period, setPeriod] = useState<'am' | 'pm'>(minutesNow < 15 * 60 ? 'am' : 'pm');
  const [editing, setEditing] = useState(false);
  const weekday = weekdayOf(today);

  const save = (skin: Skin, experience: Experience) => {
    // Changing retinol frequency restarts the four-week clock used for step-up advice.
    const changed = experience !== s.cfg.experience || skin !== s.cfg.skin || !s.cfg.since;
    setSkincare(ctx, { skin, experience, ...(changed ? { since: today } : {}) });
    ensureSkincareHabits(ctx);
    setEditing(false);
    toast('Skincare routine saved', { kind: 'success' });
  };

  if (!s.configured) {
    return (
      <div className="space-y-5">
        <header><h1 className="font-display text-2xl font-semibold">Skincare</h1><p className="text-sm text-muted">A day and a night routine, with vitamin C, niacinamide and retinol rotated for you.</p></header>
        <Setup onSave={save} />
      </div>
    );
  }

  const state = period === 'am' ? s.am : s.pm;
  const steps = routine(period, weekday, s.cfg, s.paused);
  const night = nightActive(weekday, s.cfg, s.paused);
  const heading = period === 'am' ? 'Morning routine' : night === 'retinol' ? 'Night routine: retinol night' : s.paused ? 'Night routine: recovery (retinol paused)' : 'Night routine: recovery night';
  const step = nextExperience(s.cfg);

  return (
    <div className="space-y-5">
      <header><h1 className="font-display text-2xl font-semibold">Skincare</h1>
        <p className="text-sm text-muted">{retinolNights(s.cfg)} retinol nights a week, vitamin C {s.cfg.skin === 'sensitive' ? 'every other morning' : 'every morning'}.</p></header>

      <Segmented label="Routine" value={period} onChange={setPeriod} options={[{ value: 'am', label: <span className="inline-flex items-center gap-1.5"><Sun size={16} aria-hidden /> Day</span> }, { value: 'pm', label: <span className="inline-flex items-center gap-1.5"><Moon size={16} aria-hidden /> Night</span> }]} />

      <Card className="p-4 space-y-4">
        <h2 className="font-display text-lg font-semibold">{heading}</h2>
        <ol className="space-y-2.5">
          {steps.map((st, i) => (
            <li key={st.key} className="flex gap-3">
              <span className="size-7 shrink-0 rounded-full bg-surface-2 grid place-items-center text-sm font-semibold" aria-hidden>{i + 1}</span>
              <div className="min-w-0"><p className="font-medium text-sm">{st.title}</p><p className="text-xs text-muted">{st.detail}</p></div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Check size={18} />} variant={state.done ? 'secondary' : 'primary'} onClick={() => logSkincare(ctx, period, today, state.done ? 'none' : 'done')}>
            {state.done ? 'Done. Tap to undo' : `Mark ${period === 'am' ? 'morning' : 'night'} done`}
          </Button>
          {state.done && <Chip selected={state.irritated} onClick={() => logSkincare(ctx, period, today, state.irritated ? 'done' : 'irritated')}>Skin felt irritated</Chip>}
        </div>
      </Card>

      <Section title="Suggestions">
        <ul className="space-y-2">
          {s.suggestions.map(x => (
            <li key={x.id} className={cn('rounded-md px-3 py-2.5 text-sm border space-y-2', x.level === 'warn' ? 'bg-warn-soft text-warn border-warn/30' : x.level === 'good' ? 'bg-accent-soft text-accent border-accent/20' : 'bg-surface text-ink border-line')}>
              <p>{x.text}</p>
              {x.action === 'step_up' && step && <Button size="sm" onClick={() => save(s.cfg.skin, step)}>Go up to {retinolNights({ ...s.cfg, experience: step })} nights</Button>}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Your week">
        <Card className="p-3 space-y-2">
          <div className="grid grid-cols-7 gap-1.5 text-center" role="table" aria-label="Weekly rotation">
            {weekRotation(s.cfg, false).map(d => (
              <div key={d.weekday} role="row" aria-label={`${weekdayName(d.weekday, true)}: morning ${ACTIVE_NAME[d.am]}, night ${ACTIVE_NAME[d.pm]}`}
                className={cn('rounded-md border px-0.5 py-1.5 space-y-1', d.weekday === weekday ? 'border-accent bg-accent-soft' : 'border-line')}>
                <p className="text-[11px] font-semibold text-muted">{weekdayName(d.weekday)}</p>
                <p className="text-[10px] leading-tight"><Sun size={10} className="inline" aria-hidden /> {SHORT[d.am]}</p>
                <p className={cn('text-[10px] leading-tight', d.pm === 'retinol' && 'font-semibold text-accent')}><Moon size={10} className="inline" aria-hidden /> {SHORT[d.pm]}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted">Vit C = vitamin C, Niac = niacinamide, Retin = retinol. Sunscreen and moisturiser every day.</p>
        </Card>
      </Section>

      <Section title="The three actives">
        <ul className="space-y-2">{GUIDE.map(g => (
          <li key={g.name}><Card className="p-3 space-y-0.5"><p className="font-semibold text-sm">{g.name} <span className="font-normal text-muted">· {g.when}</span></p><p className="text-xs text-muted">{g.how}</p><p className="text-xs text-muted">{g.pairing}</p></Card></li>))}
        </ul>
      </Section>

      <Section title="Your skin">
        {editing ? <Setup onSave={save} initial={s.cfg} /> : <Button variant="secondary" block onClick={() => setEditing(true)}>Change skin type or retinol level</Button>}
      </Section>
    </div>
  );
}
