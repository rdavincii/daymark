import { useState } from 'react';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { Field, Segmented, TextArea, TextInput } from '@/ui/Field';
import { MoodPicker } from '@/ui/Mood';
import { checkinId, finishEvening, finishMorning, gratitudeId, saveCheckin, saveGratitude } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { formatDate, type LocalDate } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { promptText, gratitudePrompt } from './prompts';

export type CheckinMode = 'morning' | 'evening';

/**
 * Morning check-in / evening reflection. Skip any question; save a partial answer; edit later.
 * Closing the sheet saves what you wrote. "Finish" marks the routine done for the day.
 * (Mood here is a simple self-note. It is not a medical measurement.)
 */
export function CheckinSheet({ open, onClose, date, mode: initialMode, onDateChange }: { open: boolean; onClose: () => void; date: LocalDate; mode: CheckinMode; onDateChange?: (d: LocalDate) => void }) {
  const { ctx, profile, dateFormat, today } = useSettings();
  const [mode, setMode] = useState<CheckinMode>(initialMode);
  const c = ctx.engine.get('daily_checkins', checkinId(ctx, date));
  const ck = c && !c.deleted_at ? c : null;
  const g = ctx.engine.get('gratitude_entries', gratitudeId(ctx, date));
  const gr = g && !g.deleted_at ? g : null;
  const P = profile.prompts;

  const [v, setV] = useState({
    morning_mood: ck?.morning_mood ?? null, morning_priority: ck?.morning_priority ?? '', morning_meaningful: ck?.morning_meaningful ?? '', morning_remember: ck?.morning_remember ?? '',
    evening_mood: ck?.evening_mood ?? null, evening_went_well: ck?.evening_went_well ?? '', evening_improve: ck?.evening_improve ?? '', evening_tomorrow: ck?.evening_tomorrow ?? '',
    g1: gr?.grateful_1 ?? '', g2: gr?.grateful_2 ?? '', g3: gr?.grateful_3 ?? '', learned: gr?.learned ?? '',
  });
  const text = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));
  const done = mode === 'morning' ? !!ck?.morning_completed_at : !!ck?.evening_completed_at;

  function persist() {
    const hasMorning = v.morning_mood !== null || [v.morning_priority, v.morning_meaningful, v.morning_remember].some(x => x.trim());
    const hasEvening = v.evening_mood !== null || [v.evening_went_well, v.evening_improve, v.evening_tomorrow].some(x => x.trim());
    if (hasMorning || ck?.morning_mood != null || ck?.morning_priority) {
      saveCheckin(ctx, date, { morning_mood: v.morning_mood, morning_priority: v.morning_priority, morning_meaningful: v.morning_meaningful, morning_remember: v.morning_remember });
    }
    if (hasEvening || ck?.evening_mood != null || ck?.evening_went_well) {
      saveCheckin(ctx, date, { evening_mood: v.evening_mood, evening_went_well: v.evening_went_well, evening_improve: v.evening_improve, evening_tomorrow: v.evening_tomorrow });
    }
    const gratitudeTouched = [v.g1, v.g2, v.g3, v.learned].some(x => x.trim()) || !!gr;
    if (mode === 'evening' && gratitudeTouched) saveGratitude(ctx, date, { grateful_1: v.g1, grateful_2: v.g2, grateful_3: v.g3, learned: v.learned });
  }

  function saveAndClose() { persist(); toast('Saved', { kind: 'success' }); onClose(); }
  function finish() {
    persist();
    if (mode === 'morning') finishMorning(ctx, date); else finishEvening(ctx, date);
    toast(mode === 'morning' ? 'Morning check-in done' : 'Evening reflection done', { kind: 'success', detail: 'Nice. See you tomorrow.' });
    onClose();
  }

  return (
    <Sheet open={open} onClose={saveAndClose} title={`${mode === 'morning' ? 'Morning check-in' : 'Evening reflection'} · ${formatDate(date, dateFormat)}`} wide
      footer={<div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={saveAndClose}>Save for later</Button>
        <Button className="flex-1" onClick={finish}>{done ? 'Update' : 'Finish'}</Button>
      </div>}>
      <div className="space-y-5">
        <Segmented label="Routine" value={mode} onChange={setMode} options={[{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }]} />
        {onDateChange && (
          <TextInput label="Date" type="date" value={date} max={today}
            onChange={e => { if (e.target.value) { persist(); onDateChange(e.target.value); } }} />
        )}
        <p className="text-sm text-muted">Skip anything you like. You can come back and edit this later.</p>

        {mode === 'morning' ? (
          <>
            <Field label={promptText('morning_mood', P)}><MoodPicker value={v.morning_mood} onChange={m => setV(s => ({ ...s, morning_mood: m }))} label="Morning mood" /></Field>
            <TextInput label={promptText('morning_priority', P)} value={v.morning_priority} onChange={text('morning_priority')} maxLength={500} />
            <TextArea label={promptText('morning_meaningful', P)} value={v.morning_meaningful} onChange={text('morning_meaningful')} rows={2} maxLength={1000} />
            <TextInput label={promptText('morning_remember', P)} value={v.morning_remember} onChange={text('morning_remember')} maxLength={1000} />
          </>
        ) : (
          <>
            <Field label={promptText('evening_mood', P)}><MoodPicker value={v.evening_mood} onChange={m => setV(s => ({ ...s, evening_mood: m }))} label="Evening mood" /></Field>
            <TextArea label={promptText('evening_went_well', P)} value={v.evening_went_well} onChange={text('evening_went_well')} rows={2} maxLength={2000} />
            <TextArea label={promptText('evening_improve', P)} value={v.evening_improve} onChange={text('evening_improve')} rows={2} maxLength={2000} />
            <Field label={promptText('grateful', P)} hint="Saved to today’s gratitude entry.">
              <div className="space-y-2">
                {(['g1', 'g2', 'g3'] as const).map((k, i) => <TextInput key={k} aria-label={`Grateful for, number ${i + 1}`} value={v[k]} onChange={text(k)} maxLength={1000} placeholder={gratitudePrompt('grateful', date, i)} />)}
              </div>
            </Field>
            <TextInput label={promptText('learned', P)} value={v.learned} onChange={text('learned')} maxLength={1000} />
            <TextInput label={promptText('evening_tomorrow', P)} value={v.evening_tomorrow} onChange={text('evening_tomorrow')} maxLength={500} />
          </>
        )}
      </div>
    </Sheet>
  );
}
