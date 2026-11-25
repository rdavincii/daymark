import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Flame, Moon, Quote, Sun, X } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card, EmptyState, Section } from '@/ui/Card';
import { TextInput } from '@/ui/Field';
import { ProgressRing } from '@/ui/ProgressRing';
import { useSettings } from '@/data/settings';
import { useRows } from '@/data/DataProvider';
import { saveGratitude } from '@/data/actions';
import { addDays, endOfWeek, formatDate, greetingFor, startOfWeek, rangeDays } from '@/lib/dates';
import { weekdayLabels } from '@/lib/calendar';
import { entryStreak } from '@/lib/streaks';
import { toast } from '@/lib/toast';
import { habitToday, scheduledOn, useHabitData } from '@/features/habits/habitData';
import { HabitRow } from '@/features/habits/HabitRow';
import { StarterPicker } from '@/features/habits/StarterPicker';
import { usePlans, isOverdue } from '@/features/planner/planData';
import { PlanRow } from '@/features/planner/PlanRow';
import { QuickAdd } from '@/features/planner/QuickAdd';
import { CheckinSheet, type CheckinMode } from '@/features/journal/CheckinSheet';
import { GratitudeSheet } from '@/features/journal/GratitudeSheet';
import { useCheckins, useGratitude } from '@/features/journal/journalData';
import { gratitudePrompt } from '@/features/journal/prompts';
import { quoteFor } from '@/lib/quotes';
import { TodayWorkout } from './TodayWorkout';
import { TodaySkincare } from './TodaySkincare';
import { TodayGame } from './TodayGame';
import { Garden } from '@/features/habits/Garden';
import { TodayWater } from './TodayWater';

export default function TodayPage() {
  const { ctx, profile, today, minutesNow, weekStart, dateFormat, weeklyGoalDays, gamification, update } = useSettings();
  const data = useHabitData();
  const plans = usePlans();
  const comps = useRows('habit_completions');
  const gratitude = useGratitude();
  const { byDate: checkins } = useCheckins();
  const [sheet, setSheet] = useState<{ kind: 'checkin'; mode: CheckinMode } | { kind: 'gratitude' } | null>(null);
  const [quick, setQuick] = useState('');
  // reminders link here with ?checkin=morning|evening
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const c = params.get('checkin');
    if (c === 'morning' || c === 'evening') { setSheet({ kind: 'checkin', mode: c }); setParams({}, { replace: true }); }
  }, [params, setParams]);

  const name = profile.display_name;
  const scheduled = useMemo(() => scheduledOn(data.active, today), [data.active, today]);
  const weekly = useMemo(() => data.active.filter(h => h.frequency_type === 'weekly_target'), [data.active]);
  const states = scheduled.map(h => habitToday(h, data.mapFor(h.id), today, today, weekStart).state);
  const done = states.filter(s => s === 'done').length;
  const due = states.filter(s => s !== 'skipped').length;
  const fraction = due > 0 ? done / due : 0;

  // days with at least one completed habit → overall active-day streak
  const doneDates = useMemo(() => new Set(comps.filter(c => c.status === 'done').map(c => c.local_date)), [comps]);
  const streak = useMemo(() => entryStreak(doneDates, today), [doneDates, today]);
  const wStart = startOfWeek(today, weekStart), wEnd = endOfWeek(today, weekStart);
  const weekDays = rangeDays(wStart, wEnd);
  const activeThisWeek = weekDays.filter(d => doneDates.has(d)).length;

  const todayPlans = plans.on(today).filter(p => p.status === 'open');
  const overdue = plans.all.filter(p => isOverdue(p, today)).slice(0, 5);
  const priorities = todayPlans.slice(0, 3);
  const upcoming = useMemo(() => {
    const out: { date: string; list: typeof plans.all }[] = [];
    for (let i = 1; i <= 7; i++) { const d = addDays(today, i); const l = plans.on(d).filter(p => p.status === 'open'); if (l.length) out.push({ date: d, list: l }); }
    return out;
  }, [plans, today]);

  const yesterday = addDays(today, -1);
  const missedYesterday = useMemo(() => {
    const sch = scheduledOn(data.active.filter(h => h.start_date <= yesterday), yesterday);
    return sch.length > 0 && sch.every(h => data.mapFor(h.id).get(yesterday)?.status !== 'done') && done === 0;
  }, [data, yesterday, done]);

  const ck = checkins.get(today);
  const todaysGratitude = gratitude.byDate.get(today);
  const hasAnything = data.active.length > 0 || plans.all.length > 0;
  const showWelcome = !hasAnything && data.archived.length === 0 && !profile.onboarding.demo_dismissed;
  const evening = minutesNow >= 17 * 60;

  function addGratitude() {
    const text = quick.trim();
    if (!text) return;
    const g = todaysGratitude;
    const slot = (['grateful_1', 'grateful_2', 'grateful_3'] as const).find(k => !(g?.[k] ?? '').trim());
    if (!slot) { setSheet({ kind: 'gratitude' }); return; }
    saveGratitude(ctx, today, { [slot]: text });
    setQuick('');
    toast('Gratitude saved', { kind: 'success' });
  }

  return (
    <div className="space-y-6 dm-stagger">
      <header>
        <p className="text-sm text-muted">{formatDate(today, dateFormat, { year: true, long: true })}</p>
        <h1 className="font-display text-2xl font-semibold">{greetingFor(minutesNow)}, {name}</h1>
      </header>

      <figure className="rounded-lg bg-accent-soft px-4 py-3.5 flex gap-3">
        <Quote size={18} className="text-accent shrink-0 mt-0.5" aria-hidden />
        <div>
          <blockquote className="font-display text-[1.0625rem] leading-snug text-ink">{quoteFor(today)}</blockquote>
          <figcaption className="text-xs text-muted mt-1">Today’s reminder</figcaption>
        </div>
      </figure>

      {showWelcome && (
        <Card className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold">Welcome to Daymark</h2>
              <p className="text-sm text-muted">Pick a few habits to begin, or add your own. The ones below are only suggestions; nothing is saved until you choose them.</p>
            </div>
            <button aria-label="Dismiss welcome" className="press p-2 -m-2 text-muted" onClick={() => update({ onboarding: { ...profile.onboarding, demo_dismissed: true } })}><X size={18} /></button>
          </div>
          <StarterPicker />
        </Card>
      )}

      {missedYesterday && (
        <p role="status" className="text-sm bg-accent-soft text-ink rounded-lg px-4 py-3">Yesterday got away from you. That happens to everyone. Today is a fresh page; pick one small thing to start.</p>
      )}

      {hasAnything && <TodayGame data={data} due={due} done={done} streak={streak.current} reflected={!!(ck?.morning_completed_at || ck?.evening_completed_at || todaysGratitude)} />}

      <TodayWorkout />

      <TodaySkincare />

      {hasAnything && <TodayWater data={data} />}

      {hasAnything && (
        <Card className="p-4 flex items-center gap-5">
          <ProgressRing value={fraction} size={104} label={`${done} of ${due} habits done today`}>
            <span className="font-display text-xl font-semibold">{due > 0 ? `${done}/${due}` : '–'}</span>
          </ProgressRing>
          <div className="space-y-1.5 min-w-0">
            <p className="font-medium">{due === 0 ? 'Nothing due today' : done === due ? 'All done for today' : `${due - done} left today`}</p>
            <p className="text-sm text-muted flex items-center gap-1.5"><Flame size={16} aria-hidden className="text-accent" />
              {streak.current > 0 ? `${streak.current}-day active streak` : 'No active streak yet'}{streak.best > streak.current ? ` · best ${streak.best}` : ''}</p>
            <p className="text-sm text-muted">{activeThisWeek} active {activeThisWeek === 1 ? 'day' : 'days'} this week{gamification ? ` · goal ${weeklyGoalDays}` : ''}</p>
          </div>
        </Card>
      )}

      {data.active.length > 0 && <Section title="Your garden"><Card className="p-2"><Garden data={data} compact /></Card></Section>}

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" icon={<Sun size={18} />} aria-label="Morning check-in" onClick={() => setSheet({ kind: 'checkin', mode: 'morning' })}>{ck?.morning_completed_at ? 'Morning ✓' : 'Morning'}</Button>
        <Button variant={evening && !ck?.evening_completed_at ? 'primary' : 'secondary'} icon={<Moon size={18} />} aria-label="Evening reflection" onClick={() => setSheet({ kind: 'checkin', mode: 'evening' })}>{ck?.evening_completed_at ? 'Evening ✓' : 'Evening'}</Button>
      </div>

      <Section title="Habits" action={<Link to="/habits" className="text-sm text-accent font-medium">Manage</Link>}>
        {scheduled.length === 0 && weekly.length === 0 ? (
          <Card><EmptyState title={data.active.length ? 'No habits scheduled today' : 'No habits yet'}>
            {data.active.length ? 'Enjoy the rest day.' : 'Add one on the Habits tab.'}</EmptyState></Card>
        ) : (
          <ul className="space-y-2.5">
            {scheduled.map(h => <HabitRow key={h.id} habit={h} map={data.mapFor(h.id)} date={today} />)}
            {weekly.map(h => <HabitRow key={h.id} habit={h} map={data.mapFor(h.id)} date={today} />)}
          </ul>
        )}
      </Section>

      <Section title="Priorities" action={<Link to="/planner" className="text-sm text-accent font-medium">Planner</Link>}>
        <QuickAdd defaultDate={today} placeholder="Add a task, e.g. “call mum tomorrow 5pm”" />
        {overdue.length > 0 && (
          <div className="space-y-2"><p className="text-xs font-semibold text-muted px-1">Overdue</p>
            <ul className="space-y-2">{overdue.map(p => <PlanRow key={p.id} plan={p} showDate compact />)}</ul></div>
        )}
        {priorities.length > 0
          ? <ul className="space-y-2">{priorities.map(p => <PlanRow key={p.id} plan={p} compact />)}</ul>
          : overdue.length === 0 && <p className="text-sm text-muted px-1">Nothing planned for today.</p>}
        {todayPlans.length > 3 && <p className="text-xs text-muted px-1">+{todayPlans.length - 3} more in the planner</p>}
      </Section>

      {upcoming.length > 0 && (
        <Section title="Coming up">
          <Card className="divide-y divide-line">
            {upcoming.map(u => (
              <div key={u.date} className="p-3">
                <p className="text-xs font-semibold text-muted mb-1">{formatDate(u.date, dateFormat, { long: true })}</p>
                <ul className="space-y-1">{u.list.slice(0, 3).map(p => <li key={p.id} className="text-sm truncate">{p.title}</li>)}</ul>
              </div>
            ))}
          </Card>
        </Section>
      )}

      <Section title="Gratitude">
        <Card className="p-4 space-y-3">
          {todaysGratitude && <p className="text-sm text-muted">Saved today. Add more or <button className="text-accent font-medium" onClick={() => setSheet({ kind: 'gratitude' })}>edit</button>.</p>}
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); addGratitude(); }}>
            <div className="flex-1"><TextInput aria-label="One thing I’m grateful for" value={quick} onChange={e => setQuick(e.target.value)} maxLength={1000} placeholder={gratitudePrompt('grateful', today, 0)} /></div>
            <Button type="submit" disabled={!quick.trim()}>Save</Button>
          </form>
        </Card>
      </Section>

      <Section title="This week">
        <Card className="p-4">
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekDays.map((d, i) => (
              <div key={d} className="space-y-1">
                <p className="text-xs text-muted">{weekdayLabels(weekStart)[i]}</p>
                <div aria-label={`${d}${doneDates.has(d) ? ', active' : ''}`} className={`mx-auto size-7 rounded-full grid place-items-center text-xs ${doneDates.has(d) ? 'bg-accent text-accent-ink' : d === today ? 'ring-1 ring-accent' : 'bg-surface-2'}`}>{doneDates.has(d) ? '✓' : ''}</div>
              </div>
            ))}
          </div>
        </Card>
      </Section>

      {sheet?.kind === 'checkin' && <CheckinSheet open onClose={() => setSheet(null)} date={today} mode={sheet.mode} />}
      {sheet?.kind === 'gratitude' && <GratitudeSheet open onClose={() => setSheet(null)} date={today} />}
    </div>
  );
}
