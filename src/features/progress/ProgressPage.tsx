import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import { Card, EmptyState, Section } from '@/ui/Card';
import { Segmented } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { ProgressRing } from '@/ui/ProgressRing';
import { moodLabel } from '@/ui/Mood';
import { useSettings } from '@/data/settings';
import { useRows } from '@/data/DataProvider';
import { addDays, formatDate, monthName, parts, rangeDays, startOfWeek, startOfMonth, type LocalDate } from '@/lib/dates';
import { habitTotals, type Period } from '@/lib/totals';
import { addStats, entryStreak, rangeStats, streaks, type RangeStats } from '@/lib/streaks';
import { ACHIEVEMENTS, levelProgress, levelTitle } from '@/lib/xp';
import { useHabitData } from '@/features/habits/habitData';
import { useGratitude, useJournal, useCheckins } from '@/features/journal/journalData';
import { cn } from '@/lib/cn';

const noMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}%`);
const MIN_OPPORTUNITIES = 5;   // don't rank a habit on fewer data points than this

export default function ProgressPage() {
  const { today, weekStart, dateFormat, gamification } = useSettings();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [period, setPeriod] = useState<Period>('week');
  const data = useHabitData();
  const comps = useRows('habit_completions');
  const plans = useRows('plans');
  const xpRows = useRows('xp_events');
  const earned = useRows('achievements');
  const { dates: gDates } = useGratitude();
  const { entries: journal } = useJournal();
  const { all: checkins } = useCheckins();

  const from = addDays(today, -(days - 1));
  const range = useMemo(() => rangeDays(from, today), [from, today]);

  const perHabit = useMemo(() => data.active.map(h => {
    const map = data.mapFor(h.id);
    return { habit: h, stats: rangeStats(h, map, from, today, today, weekStart), streak: streaks(h, map, today, weekStart) };
  }), [data, from, today, weekStart]);
  const overall: RangeStats = perHabit.reduce<RangeStats>((a, p) => addStats(a, p.stats), { scheduled: 0, done: 0, skipped: 0, rate: null });
  const ranked = perHabit.filter(p => p.stats.scheduled >= MIN_OPPORTUNITIES && p.stats.rate !== null).sort((a, b) => b.stats.rate! - a.stats.rate!);
  const strongest = ranked.slice(0, 3);
  const attention = [...ranked].reverse().filter(p => p.stats.rate! < 0.7).slice(0, 3);

  // heatmap: last 12 weeks, share of scheduled habits completed per day
  const heat = useMemo(() => {
    const start = startOfWeek(addDays(today, -83), weekStart);
    const doneBy = new Map<LocalDate, number>();
    for (const c of comps) if (c.status === 'done') doneBy.set(c.local_date, (doneBy.get(c.local_date) ?? 0) + 1);
    const weeks: { date: LocalDate; n: number; frac: number | null }[][] = [];
    for (let w = start; w <= today; w = addDays(w, 7)) {
      weeks.push(Array.from({ length: 7 }, (_, i) => {
        const date = addDays(w, i);
        if (date > today) return { date, n: -1, frac: null };
        const n = doneBy.get(date) ?? 0;
        const sched = data.active.filter(h => {
          if (h.frequency_type === 'weekly_target' || h.start_date > date) return false;
          const st = rangeStats(h, data.mapFor(h.id), date, date, today, weekStart);
          return st.scheduled + st.skipped > 0;
        }).length;
        return { date, n, frac: n === 0 ? 0 : Math.min(1, n / Math.max(sched, n)) };
      }));
    }
    return weeks;
  }, [comps, data, today, weekStart]);

  // total habits completed per week / month (independent of the range selector)
  const totals = useMemo(() => habitTotals(comps.filter(c => c.status === 'done').map(c => c.local_date), period, today, weekStart, 12), [comps, period, today, weekStart]);
  const totalDone = totals.reduce((s, b) => s + b.count, 0);
  const bestBucket = totals.reduce((m, b) => (b.count > m.count ? b : m), totals[0]!);
  const unitWord = period === 'week' ? 'week' : 'month';

  // gratitude / journal frequency in range
  const gDays = range.filter(d => gDates.has(d)).length;
  const jDates = useMemo(() => new Set(journal.map(e => e.local_date)), [journal]);
  const jDays = range.filter(d => jDates.has(d)).length;
  const gStreak = entryStreak(gDates, today);

  // planned vs completed, by week (last 8)
  const planWeeks = useMemo(() => {
    const thisWeek = startOfWeek(today, weekStart);
    return Array.from({ length: 8 }, (_, i) => {
      const w = addDays(thisWeek, -7 * (7 - i)), e = addDays(w, 6);
      const inW = plans.filter(p => !p.deleted_at && p.plan_date >= w && p.plan_date <= e && p.plan_date <= today);
      return { label: `${parts(w).d} ${monthName(parts(w).m)}`, planned: inW.length, completed: inW.filter(p => p.status === 'done').length };
    });
  }, [plans, today, weekStart]);
  const planTotal = planWeeks.reduce((s, w) => s + w.planned, 0);

  // mood trend (evening mood preferred, otherwise morning)
  const mood = useMemo(() => range.map(d => {
    const c = checkins.find(x => x.local_date === d);
    const v = c ? (c.evening_mood ?? c.morning_mood) : null;
    return { date: d, label: `${parts(d).d} ${monthName(parts(d).m)}`, mood: v };
  }), [range, checkins]);
  const moodPoints = mood.filter(m => m.mood !== null).length;

  // monthly records
  const monthly = useMemo(() => {
    const by = new Map<string, Set<LocalDate>>();
    for (const c of comps) if (c.status === 'done') { const k = startOfMonth(c.local_date); (by.get(k) ?? by.set(k, new Set()).get(k)!).add(c.local_date); }
    const list = [...by.entries()].map(([k, s]) => ({ month: k, active: s.size })).sort((a, b) => b.active - a.active);
    return { thisMonth: by.get(startOfMonth(today))?.size ?? 0, best: list[0] ?? null };
  }, [comps, today]);

  const xp = xpRows.reduce((s, e) => s + e.xp, 0);
  const lp = levelProgress(xp);
  const earnedKeys = new Map(earned.map(a => [a.key, a.earned_on]));

  const hasAny = comps.length > 0 || plans.length > 0 || gDates.size > 0 || journal.length > 0 || checkins.length > 0;
  if (!hasAny) {
    return <div className="space-y-5"><h1 className="font-display text-2xl font-semibold">Progress</h1>
      <Card><EmptyState icon={<BarChart3 size={24} />} title="Nothing to show yet">Complete a habit, write a gratitude line or finish a task, and your progress appears here. There are no placeholder numbers.</EmptyState></Card></div>;
  }

  return (
    <div className="space-y-6 dm-stagger">
      <h1 className="font-display text-2xl font-semibold">Progress</h1>
      <Segmented label="Time range" value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />

      <Section title="Habit completion">
        <Card className="p-4 flex items-center gap-5">
          <ProgressRing value={overall.rate ?? 0} size={96} label={`Overall completion ${pct(overall.rate)}`}><span className="font-display text-lg font-semibold">{pct(overall.rate)}</span></ProgressRing>
          <div className="text-sm space-y-1">
            {overall.scheduled > 0
              ? <p>{overall.done} of {overall.scheduled} scheduled check-ins done{overall.skipped ? `, ${overall.skipped} skipped` : ''}.</p>
              : <p className="text-muted">No habits have been due in this period yet.</p>}
            <p className="text-muted">Skipped and unscheduled days are not counted against you.</p>
          </div>
        </Card>
        {perHabit.length > 0 && (
          <Card className="divide-y divide-line">
            {perHabit.map(p => (
              <div key={p.habit.id} className="p-3 flex items-center gap-3">
                <Icon name={p.habit.icon} className="text-accent shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{p.habit.name}</p>
                  <div className="h-1.5 rounded-full bg-surface-2 mt-1.5 overflow-hidden" role="img" aria-label={`${p.habit.name}: ${pct(p.stats.rate)}`}>
                    <div className="h-full w-full bg-accent rounded-full dm-bar" style={{ transform: `scaleX(${p.stats.rate ?? 0})` }} />
                  </div>
                </div>
                <div className="text-right text-xs text-muted w-16 shrink-0"><p className="text-sm font-semibold text-ink">{pct(p.stats.rate)}</p><p>{p.streak.current} {p.streak.unit === 'weeks' ? 'wk' : 'd'} streak</p></div>
              </div>
            ))}
          </Card>
        )}
        {ranked.length === 0 && perHabit.length > 0 && <p className="text-sm text-muted px-1">Strongest and needs-attention habits show up once a habit has at least {MIN_OPPORTUNITIES} check-ins in the period.</p>}
        {strongest.length > 0 && <p className="text-sm px-1"><span className="font-medium">Strongest:</span> {strongest.map(p => `${p.habit.name} (${pct(p.stats.rate)})`).join(', ')}</p>}
        {attention.length > 0 && <p className="text-sm px-1"><span className="font-medium">Could use some care:</span> {attention.map(p => `${p.habit.name} (${pct(p.stats.rate)})`).join(', ')}</p>}
      </Section>

      <Section title="Habits completed">
        <Segmented label="Group by" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
        <Card className="p-3">
          <div role="img" aria-label={`Habits completed per ${unitWord}, last 12. ${totals.map(b => `${b.label}: ${b.count}`).join('; ')}`} style={{ height: 190 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={totals} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--c-line)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--c-ink-muted)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--c-ink-muted)' }} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'var(--c-surface-2)' }} formatter={(v) => [`${v} done`, 'Habits']} contentStyle={{ background: 'var(--c-surface)', border: '1px solid var(--c-line)', borderRadius: 12, fontSize: 12, color: 'var(--c-ink)' }} />
                <Bar dataKey="count" name="Habits done" fill="var(--c-accent)" radius={[4, 4, 0, 0]} isAnimationActive={!noMotion()} animationDuration={400} animationEasing="ease-out" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted px-1 pt-2">
            {totalDone === 0 ? `Nothing completed in the last 12 ${unitWord}s yet.`
              : `${totalDone} completed in 12 ${unitWord}s · about ${(totalDone / 12).toFixed(1).replace(/\.0$/, '')} per ${unitWord} · best: ${bestBucket.label} (${bestBucket.count}). The last bar is this ${unitWord} so far.`}
          </p>
        </Card>
      </Section>

      <Section title="Last 12 weeks">
        <Card className="p-4 overflow-x-auto">
          <div className="flex gap-1 min-w-max" role="img" aria-label="Heatmap of habits completed per day over the last 12 weeks">
            {heat.map((w, i) => (
              <div key={i} className="grid gap-1">
                {w.map(d => (
                  <div key={d.date} title={d.n < 0 ? '' : `${formatDate(d.date, dateFormat, { year: true })}: ${d.n} done`}
                    className={cn('size-4 rounded-[4px]', d.n < 0 ? 'opacity-0' : 'bg-surface-2')}
                    style={d.frac ? { background: `color-mix(in srgb, var(--c-accent) ${Math.round(25 + d.frac * 75)}%, var(--c-surface-2))` } : undefined} />
                ))}
              </div>
            ))}
          </div>
          <p className="text-xs text-muted mt-3">Darker means more of that day’s habits were completed.</p>
        </Card>
      </Section>

      <Section title="Gratitude & journaling">
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-4"><p className="text-2xl font-display font-semibold">{gDays}<span className="text-base text-muted"> / {days}</span></p><p className="text-xs text-muted">days with gratitude{gStreak.current ? ` · ${gStreak.current}-day streak` : ''}</p></Card>
          <Card className="p-4"><p className="text-2xl font-display font-semibold">{jDays}<span className="text-base text-muted"> / {days}</span></p><p className="text-xs text-muted">days with a journal entry</p></Card>
        </div>
      </Section>

      <Section title="Tasks, planned vs completed">
        {planTotal === 0 ? <Card><p className="p-4 text-sm text-muted">No tasks with dates in the last 8 weeks.</p></Card> : (
          <Card className="p-3">
            <div role="img" aria-label={`Weekly planned and completed tasks. ${planWeeks.map(w => `${w.label}: ${w.completed} of ${w.planned} done`).join('; ')}`} style={{ height: 180 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={planWeeks} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--c-line)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--c-ink-muted)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--c-ink-muted)' }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'var(--c-surface-2)' }} contentStyle={{ background: 'var(--c-surface)', border: '1px solid var(--c-line)', borderRadius: 12, fontSize: 12, color: 'var(--c-ink)' }} />
                  <Bar dataKey="planned" name="Planned" fill="var(--c-line-strong)" radius={[4, 4, 0, 0]} isAnimationActive={!noMotion()} animationDuration={400} />
                  <Bar dataKey="completed" name="Completed" fill="var(--c-accent)" radius={[4, 4, 0, 0]} isAnimationActive={!noMotion()} animationDuration={400} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-muted px-1 pt-2"><span className="text-accent">■</span> Completed · <span className="text-muted">■</span> Planned</p>
          </Card>
        )}
      </Section>

      <Section title="Mood">
        {moodPoints < 2 ? <Card><p className="p-4 text-sm text-muted">Log your mood in a few check-ins and a trend will appear here. Mood is a personal note, not a medical measure.</p></Card> : (
          <Card className="p-3">
            <div role="img" aria-label={`Mood trend, ${moodPoints} check-ins in this period`} style={{ height: 170 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={mood} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--c-line)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--c-ink-muted)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={30} />
                  <YAxis domain={[1, 5]} ticks={[1, 3, 5]} tick={{ fontSize: 11, fill: 'var(--c-ink-muted)' }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v) => [moodLabel(Number(v)), 'Mood']} contentStyle={{ background: 'var(--c-surface)', border: '1px solid var(--c-line)', borderRadius: 12, fontSize: 12, color: 'var(--c-ink)' }} />
                  <Line type="monotone" dataKey="mood" stroke="var(--c-accent)" strokeWidth={2} dot={{ r: 3, fill: 'var(--c-accent)' }} connectNulls isAnimationActive={!noMotion()} animationDuration={400} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        )}
      </Section>

      <Section title="Records">
        <Card className="p-4 text-sm space-y-1">
          <p>Active days this month: <span className="font-semibold">{monthly.thisMonth}</span></p>
          {monthly.best ? <p>Best month: <span className="font-semibold">{monthName(parts(monthly.best.month).m, true)} {parts(monthly.best.month).y}</span> ({monthly.best.active} active days)</p> : <p className="text-muted">Complete a habit to start your records.</p>}
          {perHabit.length > 0 && <p>Longest streak: <span className="font-semibold">{Math.max(0, ...perHabit.map(p => p.streak.best))}</span> {perHabit.some(p => p.streak.unit === 'weeks') ? '(days or weeks, per habit)' : 'days'}</p>}
        </Card>
      </Section>

      {gamification && (
        <Section title="Level & badges">
          <Card className="p-4 space-y-2">
            <div className="flex items-baseline justify-between"><p className="font-display font-semibold">Level {lp.level} · {levelTitle(lp.level)}</p><p className="text-sm text-muted">{xp} XP</p></div>
            <div className="h-2 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(lp.fraction * 100)} aria-label="Progress to next level">
              <div className="h-full w-full bg-accent dm-bar" style={{ transform: `scaleX(${lp.fraction})` }} /></div>
            <p className="text-xs text-muted">{lp.toNext} XP to level {lp.level + 1}</p>
          </Card>
          <ul className="grid grid-cols-2 gap-2">
            {ACHIEVEMENTS.map(a => {
              const on = earnedKeys.get(a.key);
              return (
                <li key={a.key}><Card className={cn('p-3 flex gap-2.5 h-full', !on && 'opacity-60')}>
                  <span className={cn('size-9 rounded-full grid place-items-center shrink-0', on ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-muted')}><Icon name={a.icon} size={18} /></span>
                  <div className="min-w-0"><p className="text-sm font-medium leading-tight">{a.title}</p>
                    <p className="text-xs text-muted">{on ? `Earned ${formatDate(on, dateFormat)}` : a.description}</p></div>
                </Card></li>
              );
            })}
          </ul>
        </Section>
      )}
    </div>
  );
}
