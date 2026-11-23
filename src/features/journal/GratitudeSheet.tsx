import { useMemo, useState } from 'react';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { TextArea, TextInput } from '@/ui/Field';
import { deleteGratitude, gratitudeId, saveGratitude, type GratitudeField } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { formatDate, type LocalDate } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { gratitudePrompt } from './prompts';

/** Record or edit a day's gratitude. Every field is optional; one line is enough. */
export function GratitudeSheet({ open, onClose, date, onDateChange }: { open: boolean; onClose: () => void; date: LocalDate; onDateChange?: (d: LocalDate) => void }) {
  const { ctx, dateFormat, today } = useSettings();
  const existing = ctx.engine.get('gratitude_entries', gratitudeId(ctx, date));
  const live = existing && !existing.deleted_at ? existing : null;

  const init = useMemo(() => ({
    grateful_1: live?.grateful_1 ?? '', grateful_2: live?.grateful_2 ?? '', grateful_3: live?.grateful_3 ?? '', person: live?.person ?? '',
    happy_moment: live?.happy_moment ?? '', learned: live?.learned ?? '', achievement: live?.achievement ?? '', free_text: live?.free_text ?? '',
  }), [live]);
  const [v, setV] = useState(init);
  const set = (k: GratitudeField) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));

  function save() {
    saveGratitude(ctx, date, v);
    const any = Object.values(v).some(x => x.trim());
    toast(any ? 'Gratitude saved' : 'Cleared', { kind: 'success' });
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={`Gratitude · ${formatDate(date, dateFormat)}`} wide
      footer={<div className="flex gap-3">
        {live && <Button variant="ghost" className="text-danger" onClick={() => { deleteGratitude(ctx, date); toast('Entry deleted'); onClose(); }}>Delete</Button>}
        <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button className="flex-1" onClick={save}>Save</Button>
      </div>}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save(); }}>
        {onDateChange && (
          <TextInput label="Date" type="date" value={date} max={today}
            onChange={e => {
              if (!e.target.value) return;
              if (Object.values(v).some(x => x.trim())) saveGratitude(ctx, date, v);   // keep what you typed before switching day
              onDateChange(e.target.value);
            }} />
        )}
        <p className="text-sm text-muted">Fill in as much or as little as you like. One line is plenty.</p>
        <fieldset className="space-y-3">
          <legend className="sr-only">Three things I’m grateful for</legend>
          {(['grateful_1', 'grateful_2', 'grateful_3'] as const).map((k, i) => (
            <TextInput key={k} aria-label={`Grateful for, number ${i + 1}`} value={v[k]} onChange={set(k)} maxLength={1000}
              placeholder={gratitudePrompt('grateful', date, i)} autoFocus={i === 0 && !live} />
          ))}
        </fieldset>
        <TextInput label="A person I appreciate" value={v.person} onChange={set('person')} maxLength={1000} placeholder={gratitudePrompt('person', date)} />
        <TextInput label="A small moment that made me happy" value={v.happy_moment} onChange={set('happy_moment')} maxLength={1000} placeholder={gratitudePrompt('happy_moment', date)} />
        <TextInput label="Something I learned" value={v.learned} onChange={set('learned')} maxLength={1000} placeholder={gratitudePrompt('learned', date)} />
        <TextInput label="A personal achievement" value={v.achievement} onChange={set('achievement')} maxLength={1000} placeholder={gratitudePrompt('achievement', date)} />
        <TextArea label="Anything else (optional)" value={v.free_text} onChange={set('free_text')} rows={3} maxLength={5000} placeholder={gratitudePrompt('free_text', date)} />
        <p className="text-xs text-muted">Private to you. Never shared.</p>
      </form>
    </Sheet>
  );
}
