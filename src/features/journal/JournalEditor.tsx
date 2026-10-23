import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { TextArea, TextInput, Field } from '@/ui/Field';
import { MoodPicker } from '@/ui/Mood';
import { useConfirm } from '@/ui/Confirm';
import { deleteJournal, saveJournal } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import type { LocalDate } from '@/lib/dates';
import type { JournalEntry } from '@/types/db';

interface Draft { title: string; body: string; mood: number | null; date: LocalDate }

/**
 * Write or edit a journal entry. Text is saved to a local draft (IndexedDB) a moment after you
 * stop typing, so closing the tab, losing power, or going offline never loses your words.
 * Tap Save to store the entry in your account.
 */
export function JournalEditor({ open, onClose, entry, defaultDate }: { open: boolean; onClose: () => void; entry?: JournalEntry | null; defaultDate?: LocalDate }) {
  const { ctx, today } = useSettings();
  const confirm = useConfirm();
  const draftKey = `journal:${entry?.id ?? 'new'}`;
  const [d, setD] = useState<Draft>({ title: entry?.title ?? '', body: entry?.body ?? '', mood: entry?.mood ?? null, date: entry?.local_date ?? defaultDate ?? today });
  const [restored, setRestored] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // restore an unsaved draft, if one exists
  useEffect(() => {
    let alive = true;
    ctx.engine.getDraft(draftKey).then(raw => {
      if (!alive) return;
      if (raw) {
        try {
          const saved = JSON.parse(raw) as Draft;
          if (saved && (saved.body !== (entry?.body ?? '') || saved.title !== (entry?.title ?? ''))) { setD(saved); setRestored(true); dirty.current = true; }
        } catch { /* ignore a corrupt draft */ }
      }
      setLoaded(true);
    }).catch(() => setLoaded(true));
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (patch: Partial<Draft>) => {
    setD(s => {
      const next = { ...s, ...patch };
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => { void ctx.engine.putDraft(draftKey, JSON.stringify(next)); }, 700);
      return next;
    });
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function close() {
    if (dirty.current && (d.title.trim() || d.body.trim())) {
      void ctx.engine.putDraft(draftKey, JSON.stringify(d));   // flush immediately so nothing is lost
      toast('Draft kept on this device', { detail: 'Reopen to continue where you left off.' });
    }
    onClose();
  }

  function save() {
    const id = saveJournal(ctx, { id: entry?.id, date: d.date, title: d.title, body: d.body, mood: d.mood });
    if (!id) { toast('Write something first', { kind: 'info' }); return; }
    if (timer.current) clearTimeout(timer.current);
    dirty.current = false;
    void ctx.engine.deleteDraft(draftKey);
    toast(entry ? 'Entry updated' : 'Entry saved', { kind: 'success' });
    onClose();
  }

  async function remove() {
    if (!entry) return;
    const ok = await confirm({ title: 'Delete this entry?', message: 'It will be removed from all your devices.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    deleteJournal(ctx, entry.id);
    void ctx.engine.deleteDraft(draftKey);
    dirty.current = false;
    toast('Entry deleted');
    onClose();
  }

  const words = d.body.trim() ? d.body.trim().split(/\s+/).length : 0;

  return (
    <Sheet open={open} onClose={close} title={entry ? 'Edit entry' : 'New entry'} wide
      footer={<div className="flex gap-3">
        {entry && <Button variant="ghost" className="text-danger" icon={<Trash2 size={18} />} onClick={remove}>Delete</Button>}
        <Button variant="secondary" className="flex-1" onClick={close}>Close</Button>
        <Button className="flex-1" onClick={save}>Save</Button>
      </div>}>
      <div className="space-y-4">
        {restored && <p role="status" className="text-sm bg-accent-soft text-accent rounded-md px-3 py-2">Restored your unsaved draft.</p>}
        <TextInput label="Date" type="date" value={d.date} onChange={e => e.target.value && change({ date: e.target.value })} max={today} />
        <TextInput label="Title (optional)" value={d.title} onChange={e => change({ title: e.target.value })} maxLength={200} />
        <Field label="Mood (optional)"><MoodPicker value={d.mood} onChange={m => change({ mood: m })} label="Mood" /></Field>
        <TextArea label="What's on your mind?" value={d.body} onChange={e => change({ body: e.target.value })} rows={10} maxLength={20000}
          disabled={!loaded} autoFocus={!entry} className="min-h-48" />
        <p className="text-xs text-muted text-right" aria-live="off">{words} {words === 1 ? 'word' : 'words'}</p>
      </div>
    </Sheet>
  );
}
