import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Sheet } from '@/ui/Sheet';
import { Button } from '@/ui/Button';
import { Chip, Field, Segmented, Select, TextArea, TextInput, Toggle } from '@/ui/Field';
import { addPlan, deletePlan, updatePlan, validatePlan, type PlanInput } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import type { LocalDate } from '@/lib/dates';
import type { Plan, PlanKind, Recurrence } from '@/types/db';
import { KINDS, PRIORITY_LABEL, RECURRENCE_LABEL, usePlans } from './planData';

export function PlanForm({ open, onClose, plan, defaultDate, defaults }: {
  open: boolean; onClose: () => void; plan?: Plan | null; defaultDate?: LocalDate; defaults?: Partial<PlanInput>;
}) {
  const { ctx, today } = useSettings();
  const { categories } = usePlans();
  const [title, setTitle] = useState(plan?.title ?? defaults?.title ?? '');
  const [kind, setKind] = useState<PlanKind>(plan?.kind ?? defaults?.kind ?? 'task');
  const [date, setDate] = useState<LocalDate>(plan?.plan_date ?? defaults?.plan_date ?? defaultDate ?? today);
  const [allDay, setAllDay] = useState(plan?.all_day ?? defaults?.all_day ?? false);
  const [start, setStart] = useState(plan?.start_time?.slice(0, 5) ?? defaults?.start_time ?? '');
  const [end, setEnd] = useState(plan?.end_time?.slice(0, 5) ?? defaults?.end_time ?? '');
  const [priority, setPriority] = useState<0 | 1 | 2 | 3>(plan?.priority ?? defaults?.priority ?? 0);
  const [category, setCategory] = useState(plan?.category ?? defaults?.category ?? '');
  const [repeat, setRepeat] = useState<Recurrence | ''>(plan?.recurrence ?? defaults?.recurrence ?? '');
  const [until, setUntil] = useState(plan?.recurrence_until ?? defaults?.recurrence_until ?? '');
  const [notes, setNotes] = useState(plan?.notes ?? defaults?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  function save() {
    const input: PlanInput = {
      title, notes, kind, plan_date: date, all_day: allDay, start_time: start || null, end_time: end || null, priority,
      category, recurrence: repeat || null, recurrence_until: repeat && until ? until : null,
    };
    const problem = validatePlan(input);
    if (problem) { setError(problem); return; }
    if (plan) { updatePlan(ctx, plan.id, input); toast('Plan updated', { kind: 'success' }); }
    else { addPlan(ctx, input); toast('Plan added', { kind: 'success' }); }
    onClose();
  }

  function remove() {
    if (!plan) return;
    const id = plan.id;
    const snapshot: PlanInput = {
      title: plan.title, notes: plan.notes, kind: plan.kind, plan_date: plan.plan_date, all_day: plan.all_day, start_time: plan.start_time,
      end_time: plan.end_time, priority: plan.priority, category: plan.category, recurrence: plan.recurrence, recurrence_until: plan.recurrence_until,
    };
    deletePlan(ctx, id);
    onClose();
    toast('Plan deleted', { action: { label: 'Undo', run: () => { addPlan(ctx, snapshot); } } });
  }

  return (
    <Sheet open={open} onClose={onClose} title={plan ? 'Edit plan' : 'New plan'} wide
      footer={<div className="flex gap-3">
        {plan && <Button variant="ghost" className="text-danger" aria-label="Delete plan" icon={<Trash2 size={18} />} onClick={remove}>Delete</Button>}
        <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button className="flex-1" onClick={save}>{plan ? 'Save' : 'Add plan'}</Button>
      </div>}>
      <form className="space-y-5" onSubmit={e => { e.preventDefault(); save(); }}>
        <TextInput label="Title" value={title} onChange={e => { setTitle(e.target.value); setError(null); }} maxLength={200} autoFocus={!plan} placeholder="e.g. Submit report" />
        <Field label="Type">
          <div className="flex flex-wrap gap-2">{KINDS.map(k => <Chip key={k.value} selected={kind === k.value} onClick={() => setKind(k.value)}>{k.label}</Chip>)}</div>
        </Field>
        <TextInput label="Date" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
        <Toggle checked={allDay} onChange={v => { setAllDay(v); if (v) { setStart(''); setEnd(''); } }} label="All day" />
        {!allDay && (
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Starts (optional)" type="time" value={start} onChange={e => setStart(e.target.value)} />
            <TextInput label="Ends (optional)" type="time" value={end} onChange={e => setEnd(e.target.value)} disabled={!start} />
          </div>
        )}
        <Field label="Priority">
          <Segmented label="Priority" value={priority} onChange={v => setPriority(v as 0 | 1 | 2 | 3)} options={PRIORITY_LABEL.map((l, i) => ({ value: i, label: i === 0 ? 'None' : l }))} />
        </Field>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <TextInput label="Category (optional)" list="plan-cats" value={category ?? ''} onChange={e => setCategory(e.target.value)} maxLength={40} placeholder="e.g. Work" />
            <datalist id="plan-cats">{categories.map(c => <option key={c} value={c} />)}</datalist>
          </div>
          <Select label="Repeat" value={repeat} onChange={e => setRepeat(e.target.value as Recurrence | '')}>
            <option value="">Doesn’t repeat</option>
            {(Object.keys(RECURRENCE_LABEL) as Recurrence[]).map(r => <option key={r} value={r}>{RECURRENCE_LABEL[r]}</option>)}
          </Select>
        </div>
        {repeat && <TextInput label="Stop repeating after (optional)" type="date" value={until ?? ''} onChange={e => setUntil(e.target.value)} hint="When you finish one, the next appears automatically." />}
        <TextArea label="Notes (optional)" value={notes ?? ''} onChange={e => setNotes(e.target.value)} rows={3} maxLength={5000} />
        {error && <p role="alert" className="text-sm text-danger bg-danger-soft rounded-md px-3 py-2">{error}</p>}
      </form>
    </Sheet>
  );
}
