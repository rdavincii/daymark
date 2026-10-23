import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, Check, Flame, Minus, Pencil, Trash2 } from 'lucide-react';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { archiveHabit, clearCompletion, deleteHabit, logHabitValue, restoreHabit, setCompletion, skipHabit } from '@/data/actions';
import { Button, IconButton } from '@/ui/Button';
import { Card, Section } from '@/ui/Card';
import { Icon } from '@/ui/Icon';
import { Sheet } from '@/ui/Sheet';
import { TextInput } from '@/ui/Field';
import { useConfirm } from '@/ui/Confirm';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { addDays, addMonths, formatDate, monthName, parts, startOfWeek, endOfWeek, startOfMonth, endOfMonth, type LocalDate } from '@/lib/dates';
import { monthGrid, weekdayLabelsLong } from '@/lib/calendar';
import { dayState as libDayState, rangeStats, type DayState } from '@/lib/streaks';
import { HabitForm, categoryLabel } from './HabitForm';
import { STATE_LABEL, describeSchedule, habitStreak, useHabitData } from './habitData';

const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`);

export function HabitDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { ctx, today, weekStart } = useSettings();
  const all = useRows('habits');
  const data = useHabitData();
  const habit = all.find(h => h.id === id);
  const [month, setMonth] = useState<LocalDate>(today);
  const [editing, setEditing] = useState(false);
  const [dayOpen, setDayOpen] = useState<LocalDate | null>(null);
  const [amount, setAmount] = useState('');

  const map = habit ? data.mapFor(habit.id) : new Map();
  const grid = useMemo(() => monthGrid(month, weekStart), [month, weekStart]);

  const stats = useMemo(() => {
    if (!habit) return null;
    const m = data.mapFor(habit.id);
    const s = habitStreak(habit, m, today, weekStart);
    const last7 = rangeStats(habit, m, addDays(today, -6), today, today, weekStart);
    const last30 = rangeStats(habit, m, addDays(today, -29), today, today, weekStart);
    const thisWeek = rangeStats(habit, m, startOfWeek(today, weekStart), endOfWeek(today, weekStart), today, weekStart);
    const thisMonth = rangeStats(habit, m, startOfMonth(today), endOfMonth(today), today, weekStart);
    const total = [...m.values()].filter(c => c.status === 'done').length;
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const ws = addDays(startOfWeek(today, weekStart), -7 * (7 - i));
      return { ws, ...rangeStats(habit, m, ws, addDays(ws, 6), today, weekStart) };
    });
    return { s, last7, last30, thisWeek, thisMonth, total, weeks };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habit, data, today, weekStart]);

  if (!habit || !stats) {
    return <div className="py-10 text-center space-y-3"><p className="text-muted">That habit doesn’t exist (it may have been deleted on another device).</p><Link to="/habits" className="text-accent font-medium">Back to habits</Link></div>;
  }

  const numeric = habit.target_value != null;
  const dayState = (d: LocalDate): DayState => libDayState(habit, d, map, today);

  async function remove() {
    const ok = await confirm({ title: 'Delete this habit?', message: 'This permanently deletes the habit and all of its history. If you just want to pause it, archive it instead.', confirmLabel: 'Delete forever', danger: true });
    if (!ok) return;
    deleteHabit(ctx, habit!.id);
    toast('Habit deleted');
    navigate('/habits', { replace: true });
  }

  const { y, m } = parts(month);
  const labels = weekdayLabelsLong(weekStart);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link to="/habits" aria-label="Back to habits" className="press size-11 grid place-items-center rounded-full hover:bg-surface-2 -ml-2"><ChevronLeft size={22} /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-semibold truncate flex items-center gap-2">
            <span className="size-9 rounded-md grid place-items-center bg-accent-soft text-accent shrink-0" style={habit.color ? { color: habit.color } : undefined}><Icon name={habit.icon} size={20} /></span>
            <span className="truncate">{habit.name}</span>
          </h1>
          <p className="text-sm text-muted">{categoryLabel(habit.category)} · {describeSchedule(habit)}{numeric ? ` · ${habit.target_value}${habit.target_unit ? ' ' + habit.target_unit : ''} a day` : ''}{habit.archived_at ? ' · Archived' : ''}</p>
        </div>
        <IconButton label="Edit habit" variant="soft" onClick={() => setEditing(true)}><Pencil size={18} /></IconButton>
      </div>
      {habit.description && <p className="text-muted -mt-3">{habit.description}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label={`Current streak`} value={`${stats.s.current}`} unit={stats.s.unit} icon={<Flame size={16} className="text-accent" />} />
        <Stat label="Best streak" value={`${stats.s.best}`} unit={stats.s.unit} />
        <Stat label="Last 7 days" value={pct(stats.last7.rate)} unit={stats.last7.scheduled ? `${stats.last7.done} of ${stats.last7.scheduled}` : 'nothing due yet'} />
        <Stat label="Last 30 days" value={pct(stats.last30.rate)} unit={stats.last30.scheduled ? `${stats.last30.done} of ${stats.last30.scheduled}` : 'nothing due yet'} />
      </div>

      <Section title="History">
        <Card className="p-3 sm:p-4">
          <div className="flex items-center justify-between mb-2">
            <IconButton label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={20} /></IconButton>
            <h3 className="font-display font-semibold" aria-live="polite">{monthName(m, true)} {y}</h3>
            <IconButton label="Next month" disabled={startOfMonth(month) >= startOfMonth(today)} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={20} /></IconButton>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted mb-1" aria-hidden>{labels.map(l => <span key={l}>{l}</span>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {grid.flat().map(({ date, inMonth }) => {
              const st = dayState(date);
              const future = date > today;
              return (
                <button key={date} type="button" disabled={future || !inMonth}
                  aria-label={`${formatDate(date, 'auto', { long: true })}: ${STATE_LABEL[st]}`}
                  onClick={() => { setDayOpen(date); const v = map.get(date)?.value; setAmount(v != null ? String(v) : ''); }}
                  className={cn('press relative aspect-square rounded-md text-sm grid place-items-center border',
                    !inMonth && 'opacity-0 pointer-events-none',
                    st === 'done' && 'bg-accent text-accent-ink border-accent',
                    st === 'progress' && 'bg-accent-soft text-accent border-accent',
                    st === 'skipped' && 'bg-surface-2 text-muted border-line-strong',
                    st === 'missed' && 'border-line-strong text-ink',
                    st === 'pending' && 'border-accent text-ink',
                    (st === 'off' || st === 'upcoming') && 'border-transparent text-muted/60',
                    date === today && 'ring-2 ring-accent/40')}>
                  <span className="text-[11px] leading-none absolute top-1 left-1.5">{parts(date).d}</span>
                  {st === 'done' && <Check size={16} strokeWidth={3} aria-hidden />}
                  {st === 'skipped' && <Minus size={16} aria-hidden />}
                  {st === 'progress' && <span className="size-2 rounded-full bg-accent" aria-hidden />}
                </button>
              );
            })}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-muted">
            <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-accent" /> Done</li>
            <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-accent-soft border border-accent" /> Partly</li>
            <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-surface-2 border border-line-strong" /> Skipped</li>
            <li className="flex items-center gap-1.5"><span className="size-3 rounded border border-line-strong" /> Not done</li>
          </ul>
        </Card>
      </Section>

      <Section title="Consistency, last 8 weeks">
        <Card className="p-4">
          {stats.weeks.every(w => w.rate === null) ? <p className="text-sm text-muted">Your weekly trend will appear after your first full week.</p> : (
            <ol className="flex items-end gap-2 h-28" aria-label="Weekly completion rate, oldest to newest">
              {stats.weeks.map(w => (
                <li key={w.ws} className="flex-1 flex flex-col items-center justify-end gap-1 h-full" title={`Week of ${formatDate(w.ws)}: ${w.rate === null ? 'nothing due' : `${w.done} of ${w.scheduled}`}`}>
                  <div className={cn('w-full rounded-t-md', w.rate === null ? 'bg-surface-2' : 'bg-accent')} style={{ height: `${w.rate === null ? 6 : Math.max(6, w.rate * 100)}%` }} />
                  <span className="text-[10px] text-muted">{parts(w.ws).d}/{parts(w.ws).m}</span>
                  <span className="sr-only">{w.rate === null ? 'nothing due' : pct(w.rate)}</span>
                </li>
              ))}
            </ol>
          )}
          <p className="text-sm text-muted mt-3">
            This week: <strong className="text-ink">{stats.thisWeek.scheduled ? `${stats.thisWeek.done} of ${stats.thisWeek.scheduled}` : 'nothing due yet'}</strong>
            {' · '}This month: <strong className="text-ink">{stats.thisMonth.scheduled ? `${stats.thisMonth.done} of ${stats.thisMonth.scheduled}` : 'nothing due yet'}</strong>
            {' · '}All time: <strong className="text-ink">{stats.total} completed</strong>
          </p>
        </Card>
      </Section>

      <div className="flex flex-wrap gap-3">
        {habit.archived_at
          ? <Button variant="secondary" icon={<ArchiveRestore size={18} />} onClick={() => { restoreHabit(ctx, habit.id); toast('Habit restored', { kind: 'success' }); }}>Restore</Button>
          : <Button variant="secondary" icon={<Archive size={18} />} onClick={() => { archiveHabit(ctx, habit.id); toast('Archived. Your history is kept.', { action: { label: 'Undo', run: () => restoreHabit(ctx, habit.id) } }); }}>Archive</Button>}
        <Button variant="ghost" className="text-danger" icon={<Trash2 size={18} />} onClick={remove}>Delete</Button>
      </div>

      <Sheet open={!!dayOpen} onClose={() => setDayOpen(null)} title={dayOpen ? formatDate(dayOpen, 'auto', { long: true }) : ''}>
        {dayOpen && (
          <div className="space-y-3">
            <p className="text-sm text-muted">Currently: <strong className="text-ink">{STATE_LABEL[dayState(dayOpen)]}</strong></p>
            <Button block onClick={() => { setCompletion(ctx, habit, dayOpen, { status: 'done', value: habit.target_value }); setDayOpen(null); }}>Mark done</Button>
            {numeric && (
              <form className="flex gap-2 items-end" onSubmit={e => { e.preventDefault(); const n = Number(amount.replace(',', '.')); if (Number.isFinite(n) && n >= 0) { logHabitValue(ctx, habit, dayOpen, n); setDayOpen(null); } }}>
                <div className="flex-1"><TextInput label={`Log an amount${habit.target_unit ? ` (${habit.target_unit})` : ''}`} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></div>
                <Button type="submit" variant="secondary">Save</Button>
              </form>
            )}
            <Button block variant="secondary" onClick={() => { skipHabit(ctx, habit, dayOpen); setDayOpen(null); }}>Skip this day</Button>
            {map.get(dayOpen) && <Button block variant="ghost" onClick={() => { clearCompletion(ctx, habit.id, dayOpen); setDayOpen(null); }}>Clear this day</Button>}
          </div>
        )}
      </Sheet>

      {editing && <HabitForm open={editing} onClose={() => setEditing(false)} habit={habit} />}
    </div>
  );
}

function Stat({ label, value, unit, icon }: { label: string; value: string; unit?: string; icon?: React.ReactNode }) {
  return (
    <Card className="p-3.5">
      <p className="text-xs text-muted flex items-center gap-1.5">{icon}{label}</p>
      <p className="font-display text-2xl font-semibold mt-1 leading-none">{value}</p>
      {unit && <p className="text-xs text-muted mt-1">{unit}</p>}
    </Card>
  );
}
