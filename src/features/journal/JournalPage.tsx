import { useMemo, useState } from 'react';
import { BookHeart, ChevronLeft, ChevronRight, NotebookPen, Plus, Search, Sun, Moon, Shuffle } from 'lucide-react';
import { Button, IconButton } from '@/ui/Button';
import { Card, EmptyState, Section } from '@/ui/Card';
import { Segmented, TextInput } from '@/ui/Field';
import { MoodIcon } from '@/ui/Mood';
import { useSettings } from '@/data/settings';
import { addDays, addMonths, formatDate, monthName, parts, type LocalDate } from '@/lib/dates';
import { monthGrid, weekdayLabels } from '@/lib/calendar';
import { cn } from '@/lib/cn';
import { GratitudeSheet } from './GratitudeSheet';
import { JournalEditor } from './JournalEditor';
import { CheckinSheet, type CheckinMode } from './CheckinSheet';
import { gratitudeLines, journalSnippet, matches, useCheckins, useGratitude, useJournal } from './journalData';
import { dailyMessage } from './prompts';
import type { GratitudeEntry, JournalEntry } from '@/types/db';

type Tab = 'gratitude' | 'journal' | 'reflections';

/** Consecutive days with an entry, ending today (or yesterday: today is still open, never a failure). */
function gratitudeStreak(dates: Set<LocalDate>, today: LocalDate) {
  let d = dates.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (dates.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

export default function JournalPage() {
  const [tab, setTab] = useState<Tab>('gratitude');
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-semibold">Journal</h1>
        <p className="text-sm text-muted">{dailyMessage(useSettings().today)}</p>
      </header>
      <Segmented label="Journal section" value={tab} onChange={setTab}
        options={[{ value: 'gratitude', label: 'Gratitude' }, { value: 'journal', label: 'Journal' }, { value: 'reflections', label: 'Reflections' }]} />
      {tab === 'gratitude' && <GratitudeTab />}
      {tab === 'journal' && <JournalTab />}
      {tab === 'reflections' && <ReflectionsTab />}
    </div>
  );
}

function GratitudeCard({ g, onClick }: { g: GratitudeEntry; onClick: () => void }) {
  const { dateFormat } = useSettings();
  const lines = gratitudeLines(g);
  return (
    <button onClick={onClick} className="press w-full text-left">
      <Card className="p-4 space-y-1.5">
        <p className="text-xs font-medium text-muted">{formatDate(g.local_date, dateFormat, { year: true, long: true })}</p>
        {lines.slice(0, 3).map((l, i) => <p key={i} className="text-sm"><span className="text-muted">{l.label}: </span>{l.text}</p>)}
        {lines.length > 3 && <p className="text-xs text-muted">+{lines.length - 3} more</p>}
      </Card>
    </button>
  );
}

function GratitudeTab() {
  const { today, weekStart, dateFormat } = useSettings();
  const { entries, byDate, dates } = useGratitude();
  const [sheetDate, setSheetDate] = useState<LocalDate | null>(null);
  const [month, setMonth] = useState<LocalDate>(today);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(0);

  const streak = gratitudeStreak(dates, today);
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, -i)).filter(d => dates.has(d)).length;
  const past = useMemo(() => entries.filter(e => e.local_date !== today), [entries, today]);
  const random = past.length ? past[(pick + Math.floor(past.length / 2)) % past.length]! : null;
  const found = useMemo(() => q.trim() ? entries.filter(e => matches(gratitudeLines(e).map(l => l.text), q)) : [], [entries, q]);
  const todays = byDate.get(today);
  const grid = monthGrid(month, weekStart);
  const { y, m } = parts(month);

  return (
    <div className="space-y-5">
      <Card className="p-4">
        {todays ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Today’s gratitude</p>
            {gratitudeLines(todays).slice(0, 4).map((l, i) => <p key={i} className="text-sm">{l.text}</p>)}
            <Button variant="secondary" size="sm" onClick={() => setSheetDate(today)}>Edit</Button>
          </div>
        ) : (
          <EmptyState icon={<BookHeart size={22} />} title="What’s one good thing today?" action={<Button onClick={() => setSheetDate(today)} icon={<Plus size={18} />}>Add gratitude</Button>}>
            One line is plenty.
          </EmptyState>
        )}
      </Card>

      {entries.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-4"><p className="text-2xl font-display font-semibold">{streak}</p><p className="text-xs text-muted">{streak === 1 ? 'day' : 'days'} in a row</p></Card>
          <Card className="p-4"><p className="text-2xl font-display font-semibold">{last7}<span className="text-base text-muted"> / 7</span></p><p className="text-xs text-muted">days this past week</p></Card>
        </div>
      )}

      {random && (
        <Section title="From your past" action={<IconButton label="Show another" onClick={() => setPick(p => p + 1)}><Shuffle size={16} /></IconButton>}>
          <GratitudeCard g={random} onClick={() => setSheetDate(random.local_date)} />
        </Section>
      )}

      <Section title="Calendar">
        <Card className="p-3">
          <div className="flex items-center justify-between mb-2">
            <IconButton label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={18} /></IconButton>
            <p className="font-medium text-sm">{monthName(m, true)} {y}</p>
            <IconButton label="Next month" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={18} /></IconButton>
          </div>
          <div className="grid grid-cols-7 text-center text-xs text-muted mb-1" aria-hidden>
            {weekdayLabels(weekStart).map((w, i) => <span key={i}>{w}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {grid.flat().map(d => {
              const has = dates.has(d.date), future = d.date > today;
              return (
                <button key={d.date} disabled={future} onClick={() => setSheetDate(d.date)}
                  aria-label={`${formatDate(d.date, dateFormat, { year: true, long: true })}${has ? ', has entry' : ''}`}
                  className={cn('press aspect-square rounded-md text-sm grid place-items-center',
                    !d.inMonth && 'opacity-30', future && 'opacity-30',
                    has ? 'bg-accent text-accent-ink font-medium' : 'hover:bg-surface-2',
                    d.date === today && !has && 'ring-1 ring-accent')}>
                  {parts(d.date).d}
                </button>
              );
            })}
          </div>
        </Card>
      </Section>

      <Section title="Search & browse">
        <TextInput aria-label="Search gratitude" placeholder="Search your entries" value={q} onChange={e => setQ(e.target.value)} />
        <div className="space-y-2">
          {q.trim() && found.length === 0 && <p className="text-sm text-muted px-1">No matches.</p>}
          {(q.trim() ? found : entries.slice(0, 20)).map(g => <GratitudeCard key={g.id} g={g} onClick={() => setSheetDate(g.local_date)} />)}
          {!q.trim() && entries.length > 20 && <p className="text-xs text-muted px-1">Showing the latest 20. Search to find older entries.</p>}
        </div>
      </Section>

      {sheetDate && <GratitudeSheet key={sheetDate} open onClose={() => setSheetDate(null)} date={sheetDate} onDateChange={setSheetDate} />}
    </div>
  );
}

function JournalTab() {
  const { entries } = useJournal();
  const { dateFormat } = useSettings();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<JournalEntry | 'new' | null>(null);
  const list = useMemo(() => entries.filter(e => matches([e.title, e.body], q)), [entries, q]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <div className="flex-1"><TextInput aria-label="Search journal" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></div>
        <Button onClick={() => setEditing('new')} icon={<Plus size={18} />}>New</Button>
      </div>
      {entries.length === 0 ? (
        <Card><EmptyState icon={<NotebookPen size={22} />} title="Your journal is empty" action={<Button onClick={() => setEditing('new')}>Write an entry</Button>}>
          Write freely. Unsaved text is kept as a draft on this device.
        </EmptyState></Card>
      ) : list.length === 0 ? <p className="text-sm text-muted px-1"><Search size={14} className="inline mr-1" />No matches.</p> : (
        <ul className="space-y-2">
          {list.map(e => (
            <li key={e.id}>
              <button onClick={() => setEditing(e)} className="press w-full text-left">
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium truncate">{e.title || 'Untitled'}</p>
                    {e.mood != null && <MoodIcon value={e.mood} />}
                  </div>
                  <p className="text-xs text-muted">{formatDate(e.local_date, dateFormat, { year: true })}</p>
                  <p className="text-sm text-muted mt-1 line-clamp-2">{journalSnippet(e)}</p>
                </Card>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <JournalEditor key={editing === 'new' ? 'new' : editing.id} open onClose={() => setEditing(null)} entry={editing === 'new' ? null : editing} />}
    </div>
  );
}

function ReflectionsTab() {
  const { today, dateFormat } = useSettings();
  const { all, byDate } = useCheckins();
  const [open, setOpen] = useState<{ date: LocalDate; mode: CheckinMode } | null>(null);
  const t = byDate.get(today);
  const filled = all.filter(c => c.morning_mood != null || c.morning_priority || c.evening_mood != null || c.evening_went_well || c.morning_completed_at || c.evening_completed_at);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" icon={<Sun size={18} />} onClick={() => setOpen({ date: today, mode: 'morning' })}>{t?.morning_completed_at ? 'Morning ✓' : 'Morning'}</Button>
        <Button variant="secondary" icon={<Moon size={18} />} onClick={() => setOpen({ date: today, mode: 'evening' })}>{t?.evening_completed_at ? 'Evening ✓' : 'Evening'}</Button>
      </div>
      {filled.length === 0 ? (
        <Card><EmptyState icon={<Sun size={22} />} title="No reflections yet">A morning check-in takes about a minute. Evening reflections build a record you can look back on.</EmptyState></Card>
      ) : (
        <ul className="space-y-2">
          {filled.slice(0, 60).map(c => (
            <li key={c.id}>
              <Card className="p-4 space-y-1">
                <p className="text-xs font-medium text-muted">{formatDate(c.local_date, dateFormat, { year: true, long: true })}</p>
                {c.morning_priority && <p className="text-sm"><span className="text-muted">Priority: </span>{c.morning_priority}</p>}
                {c.evening_went_well && <p className="text-sm"><span className="text-muted">Went well: </span>{c.evening_went_well}</p>}
                {c.evening_improve && <p className="text-sm"><span className="text-muted">To improve: </span>{c.evening_improve}</p>}
                <div className="flex gap-2 pt-1">
                  <Button size="sm" variant="ghost" onClick={() => setOpen({ date: c.local_date, mode: 'morning' })}>Morning</Button>
                  <Button size="sm" variant="ghost" onClick={() => setOpen({ date: c.local_date, mode: 'evening' })}>Evening</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {open && <CheckinSheet key={`${open.date}${open.mode}`} open onClose={() => setOpen(null)} date={open.date} mode={open.mode} onDateChange={d => setOpen(o => o && { ...o, date: d })} />}
    </div>
  );
}
