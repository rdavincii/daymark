import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Card, EmptyState } from '@/ui/Card';
import { Chip, Select, TextInput } from '@/ui/Field';
import { useSettings } from '@/data/settings';
import { useRows } from '@/data/DataProvider';
import { formatDate, type LocalDate } from '@/lib/dates';
import { gratitudeLines, journalSnippet, matches } from '@/features/journal/journalData';
import { GratitudeSheet } from '@/features/journal/GratitudeSheet';
import { JournalEditor } from '@/features/journal/JournalEditor';
import { CheckinSheet } from '@/features/journal/CheckinSheet';
import { PlanRow } from '@/features/planner/PlanRow';
import type { JournalEntry } from '@/types/db';

type Kind = 'plans' | 'journal' | 'gratitude' | 'checkins';
const KIND_LABEL: Record<Kind, string> = { plans: 'Plans', journal: 'Journal', gratitude: 'Gratitude', checkins: 'Check-ins' };

export default function SearchPage() {
  const { dateFormat } = useSettings();
  const plans = useRows('plans'), journal = useRows('journal_entries'), gratitude = useRows('gratitude_entries'), checkins = useRows('daily_checkins');
  const [q, setQ] = useState('');
  const [kinds, setKinds] = useState<Kind[]>(['plans', 'journal', 'gratitude', 'checkins']);
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [open, setOpen] = useState<{ type: 'gratitude' | 'checkin'; date: LocalDate } | { type: 'journal'; entry: JournalEntry } | null>(null);

  const categories = useMemo(() => [...new Set(plans.map(p => p.category).filter((c): c is string => !!c))].sort(), [plans]);
  const inRange = (d: LocalDate) => (!from || d >= from) && (!to || d <= to);
  const active = q.trim() !== '' || category !== '' || from !== '' || to !== '';
  const toggle = (k: Kind) => setKinds(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k]);

  const res = useMemo(() => {
    if (!active) return null;
    return {
      plans: kinds.includes('plans') ? plans.filter(p => inRange(p.plan_date) && (!category || p.category === category) && matches([p.title, p.notes, p.category], q)).sort((a, b) => b.plan_date.localeCompare(a.plan_date)).slice(0, 50) : [],
      journal: kinds.includes('journal') && !category ? journal.filter(e => inRange(e.local_date) && matches([e.title, e.body], q)).sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, 50) : [],
      gratitude: kinds.includes('gratitude') && !category ? gratitude.filter(g => inRange(g.local_date) && matches(gratitudeLines(g).map(l => l.text), q) && gratitudeLines(g).length > 0).sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, 50) : [],
      checkins: kinds.includes('checkins') && !category ? checkins.filter(c => inRange(c.local_date) && matches([c.morning_priority, c.morning_meaningful, c.morning_remember, c.evening_went_well, c.evening_improve, c.evening_tomorrow], q)).sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, 50) : [],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, kinds, plans, journal, gratitude, checkins, q, category, from, to]);
  const total = res ? res.plans.length + res.journal.length + res.gratitude.length + res.checkins.length : 0;
  const date = (d: LocalDate) => formatDate(d, dateFormat, { year: true });

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-semibold">Search</h1>
      <TextInput aria-label="Search" type="search" placeholder="Search plans, journal, gratitude, check-ins" value={q} onChange={e => setQ(e.target.value)} autoFocus />
      <div className="flex gap-2 flex-wrap" role="group" aria-label="What to search">
        {(Object.keys(KIND_LABEL) as Kind[]).map(k => <Chip key={k} selected={kinds.includes(k)} onClick={() => toggle(k)}>{KIND_LABEL[k]}</Chip>)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextInput label="From" type="date" value={from} onChange={e => setFrom(e.target.value)} />
        <TextInput label="To" type="date" value={to} onChange={e => setTo(e.target.value)} />
      </div>
      {categories.length > 0 && (
        <Select label="Plan category (limits results to plans)" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">Any</option>{categories.map(c => <option key={c}>{c}</option>)}</Select>
      )}

      {!res ? <p className="text-sm text-muted px-1">Type something or choose a date range.</p>
        : total === 0 ? <Card><EmptyState icon={<Search size={22} />} title="No matches">Try fewer words or a wider date range.</EmptyState></Card>
        : (
          <div className="space-y-5">
            <p className="text-sm text-muted px-1" role="status">{total} result{total === 1 ? '' : 's'}{total >= 50 ? ' (showing up to 50 per type)' : ''}</p>
            {res.plans.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-muted uppercase tracking-wide px-1">Plans</h2>
              <ul className="space-y-2">{res.plans.map(p => <PlanRow key={p.id} plan={p} showDate />)}</ul></section>}
            {res.journal.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-muted uppercase tracking-wide px-1">Journal</h2>
              {res.journal.map(e => <button key={e.id} className="press w-full text-left" onClick={() => setOpen({ type: 'journal', entry: e })}><Card className="p-4"><p className="font-medium">{e.title || 'Untitled'}</p><p className="text-xs text-muted">{date(e.local_date)}</p><p className="text-sm text-muted mt-1 line-clamp-2">{journalSnippet(e)}</p></Card></button>)}</section>}
            {res.gratitude.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-muted uppercase tracking-wide px-1">Gratitude</h2>
              {res.gratitude.map(g => <button key={g.id} className="press w-full text-left" onClick={() => setOpen({ type: 'gratitude', date: g.local_date })}><Card className="p-4"><p className="text-xs text-muted">{date(g.local_date)}</p><p className="text-sm mt-1 line-clamp-2">{gratitudeLines(g).map(l => l.text).join(' · ')}</p></Card></button>)}</section>}
            {res.checkins.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-muted uppercase tracking-wide px-1">Check-ins</h2>
              {res.checkins.map(c => <button key={c.id} className="press w-full text-left" onClick={() => setOpen({ type: 'checkin', date: c.local_date })}><Card className="p-4"><p className="text-xs text-muted">{date(c.local_date)}</p><p className="text-sm mt-1 line-clamp-2">{[c.morning_priority, c.evening_went_well, c.evening_improve].filter(Boolean).join(' · ')}</p></Card></button>)}</section>}
          </div>
        )}

      {open?.type === 'gratitude' && <GratitudeSheet open onClose={() => setOpen(null)} date={open.date} />}
      {open?.type === 'journal' && <JournalEditor open onClose={() => setOpen(null)} entry={open.entry} />}
      {open?.type === 'checkin' && <CheckinSheet open onClose={() => setOpen(null)} date={open.date} mode="evening" />}
    </div>
  );
}
