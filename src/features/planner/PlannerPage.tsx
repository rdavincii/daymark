import { useMemo, useState } from 'react';
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button, IconButton } from '@/ui/Button';
import { Card, EmptyState, Section } from '@/ui/Card';
import { Segmented, Select } from '@/ui/Field';
import { cn } from '@/lib/cn';
import { useSettings } from '@/data/settings';
import { addDays, addMonths, endOfWeek, formatDate, monthName, parts, relativeDay, startOfWeek, type LocalDate, type Weekday } from '@/lib/dates';
import { monthGrid, weekdayLabelsLong } from '@/lib/calendar';
import { QuickAdd } from './QuickAdd';
import { PlanRow } from './PlanRow';
import { PlanForm } from './PlanForm';
import { usePlans } from './planData';
import type { Plan } from '@/types/db';

type View = 'agenda' | 'day' | 'week' | 'month';

export function PlannerPage() {
  const { today, weekStart, dateFormat } = useSettings();
  const [view, setView] = useState<View>('agenda');
  const [cursor, setCursor] = useState<LocalDate>(today);
  const [category, setCategory] = useState('');
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const { all, on, categories } = usePlans(category || null);

  const overdue = useMemo(() => all.filter(p => p.status === 'open' && p.plan_date < today), [all, today]);
  const upcoming = useMemo(() => all.filter(p => p.status === 'open' && p.plan_date >= today), [all, today]);
  const completed = useMemo(() => all.filter(p => p.status === 'done').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '')).slice(0, 40), [all]);

  const upcomingGroups = useMemo(() => {
    const m = new Map<LocalDate, Plan[]>();
    for (const p of upcoming) { const l = m.get(p.plan_date); if (l) l.push(p); else m.set(p.plan_date, [p]); }
    return [...m.entries()];
  }, [upcoming]);

  const step = view === 'month' ? (n: number) => setCursor(c => addMonths(c, n)) : view === 'week' ? (n: number) => setCursor(c => addDays(c, 7 * n)) : (n: number) => setCursor(c => addDays(c, n));
  const title = view === 'day' ? formatDate(cursor, dateFormat, { long: true, year: true })
    : view === 'week' ? `${formatDate(startOfWeek(cursor, weekStart), dateFormat)} – ${formatDate(endOfWeek(cursor, weekStart), dateFormat)}`
    : `${monthName(parts(cursor).m, true)} ${parts(cursor).y}`;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">Planner</h1>
        <Button icon={<Plus size={18} />} onClick={() => setAdding(true)}>Add plan</Button>
      </div>

      <QuickAdd defaultDate={view === 'day' ? cursor : undefined} />

      <div className="space-y-3">
        <Segmented label="View" value={view} onChange={v => { setView(v); setCursor(today); }} options={[
          { value: 'agenda', label: 'Agenda' }, { value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
        {categories.length > 0 && (
          <Select aria-label="Filter by category" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map(c => <option key={c} value={c}>#{c}</option>)}
          </Select>
        )}
      </div>

      {view !== 'agenda' && (
        <div className="flex items-center justify-between gap-2">
          <IconButton label="Previous" variant="secondary" onClick={() => step(-1)}><ChevronLeft size={20} /></IconButton>
          <div className="text-center min-w-0">
            <h2 className="font-display font-semibold truncate" aria-live="polite">{title}</h2>
            {cursor !== today && view !== 'month' && <button type="button" className="press text-xs text-accent font-medium min-h-8" onClick={() => setCursor(today)}>Jump to today</button>}
          </div>
          <IconButton label="Next" variant="secondary" onClick={() => step(1)}><ChevronRight size={20} /></IconButton>
        </div>
      )}

      {view === 'agenda' && (
        <div className="space-y-6">
          {overdue.length > 0 && (
            <Section title={`Overdue (${overdue.length})`}>
              <ul className="space-y-2">{overdue.map(p => <PlanRow key={p.id} plan={p} showDate />)}</ul>
            </Section>
          )}
          <Section title="Upcoming">
            {upcomingGroups.length === 0 ? (
              <EmptyState icon={<CalendarCheck size={24} />} title="Nothing planned" action={<Button variant="soft" onClick={() => setAdding(true)}>Add your first plan</Button>}>
                Type above, for example “Dentist friday at 3pm”, or tap Add plan.
              </EmptyState>
            ) : upcomingGroups.slice(0, 60).map(([date, list]) => (
              <div key={date} className="space-y-1.5 mb-4">
                <h3 className="text-sm font-semibold px-1">{relativeDay(date, today, dateFormat)} <span className="font-normal text-muted">{date === today || date === addDays(today, 1) ? formatDate(date, dateFormat) : ''}</span></h3>
                <ul className="space-y-2">{list.map(p => <PlanRow key={p.id} plan={p} />)}</ul>
              </div>
            ))}
          </Section>
          <section>
            <button type="button" aria-expanded={showDone} onClick={() => setShowDone(s => !s)} className="press flex items-center gap-2 text-sm font-semibold text-muted uppercase tracking-wide min-h-11">
              <ChevronDown size={16} className={showDone ? '' : '-rotate-90'} aria-hidden /> Completed ({completed.length})
            </button>
            {showDone && (completed.length === 0 ? <p className="text-sm text-muted px-1">Nothing completed yet.</p> : <ul className="space-y-2 mt-1">{completed.map(p => <PlanRow key={p.id} plan={p} showDate />)}</ul>)}
          </section>
        </div>
      )}

      {view === 'day' && <DayList date={cursor} plans={on(cursor)} />}

      {view === 'week' && (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor, weekStart), i)).map(d => (
            <Card key={d} className={cn('p-3', d === today && 'border-accent')}>
              <button type="button" className="press w-full flex items-baseline justify-between text-left min-h-9" onClick={() => { setCursor(d); setView('day'); }}>
                <span className="font-semibold">{relativeDay(d, today, dateFormat)}</span><span className="text-xs text-muted">{formatDate(d, dateFormat)}</span>
              </button>
              {on(d).length === 0 ? <p className="text-sm text-muted py-1">Free</p> : <ul className="space-y-1.5 mt-1">{on(d).map(p => <PlanRow key={p.id} plan={p} compact />)}</ul>}
            </Card>
          ))}
        </div>
      )}

      {view === 'month' && <MonthView cursor={cursor} today={today} weekStart={weekStart} on={on} onPick={d => setCursor(d)} />}

      {adding && <PlanForm open={adding} onClose={() => setAdding(false)} defaultDate={view === 'agenda' ? today : cursor} />}
    </div>
  );
}

function DayList({ date, plans }: { date: LocalDate; plans: Plan[] }) {
  const open = plans.filter(p => p.status === 'open'), done = plans.filter(p => p.status === 'done');
  if (plans.length === 0) return <EmptyState icon={<CalendarCheck size={24} />} title="A clear day">Nothing is planned for {formatDate(date)}.</EmptyState>;
  return (
    <div className="space-y-4">
      {open.length > 0 && <ul className="space-y-2">{open.map(p => <PlanRow key={p.id} plan={p} />)}</ul>}
      {done.length > 0 && <Section title="Done"><ul className="space-y-2">{done.map(p => <PlanRow key={p.id} plan={p} />)}</ul></Section>}
    </div>
  );
}

function MonthView({ cursor, today, weekStart, on, onPick }: { cursor: LocalDate; today: LocalDate; weekStart: Weekday; on: (d: LocalDate) => Plan[]; onPick: (d: LocalDate) => void }) {
  const grid = useMemo(() => monthGrid(cursor, weekStart), [cursor, weekStart]);
  const labels = weekdayLabelsLong(weekStart);
  const selected = on(cursor);
  return (
    <div className="space-y-4">
      <Card className="p-3">
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted mb-1" aria-hidden>{labels.map(l => <span key={l}>{l}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {grid.flat().map(({ date, inMonth }) => {
            const list = on(date); const open = list.filter(p => p.status === 'open').length;
            return (
              <button key={date} type="button" onClick={() => onPick(date)} aria-pressed={date === cursor}
                aria-label={`${formatDate(date, 'auto', { long: true })}${list.length ? `, ${open} open of ${list.length} plans` : ', nothing planned'}`}
                className={cn('press aspect-square rounded-md border text-sm flex flex-col items-center justify-center gap-0.5',
                  !inMonth && 'opacity-35', date === cursor ? 'bg-accent text-accent-ink border-accent' : date === today ? 'border-accent' : 'border-transparent hover:bg-surface-2')}>
                <span>{parts(date).d}</span>
                {list.length > 0 && <span className="flex gap-0.5" aria-hidden>{Array.from({ length: Math.min(3, list.length) }, (_, i) => <span key={i} className={cn('size-1.5 rounded-full', date === cursor ? 'bg-accent-ink' : open ? 'bg-accent' : 'bg-line-strong')} />)}</span>}
              </button>
            );
          })}
        </div>
      </Card>
      <Section title={formatDate(cursor, 'auto', { long: true })}>
        {selected.length === 0 ? <p className="text-sm text-muted px-1">Nothing planned.</p> : <ul className="space-y-2">{selected.map(p => <PlanRow key={p.id} plan={p} />)}</ul>}
      </Section>
    </div>
  );
}
