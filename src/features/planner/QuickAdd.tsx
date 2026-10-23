import { useMemo, useState } from 'react';
import { CornerDownLeft, Sparkles } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Chip, TextInput } from '@/ui/Field';
import { addPlan, deletePlan } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { parseQuickAdd, resolveClarification, type ParsedQuickAdd } from '@/lib/quickAdd';
import { formatDate, formatTime, type LocalDate } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { PlanForm } from './PlanForm';

/**
 * Type "Submit report tomorrow at 10 am" and press Enter. Parsed locally with fixed rules.
 * If something is ambiguous (e.g. "at 10", "3/4", "next Friday") it asks instead of guessing.
 */
export function QuickAdd({ defaultDate, placeholder }: { defaultDate?: LocalDate; placeholder?: string }) {
  const { ctx, today, dateFormat, timeFormat } = useSettings();
  const [text, setText] = useState('');
  const [resolved, setResolved] = useState<ParsedQuickAdd | null>(null);
  const [details, setDetails] = useState(false);
  const fallbackDate = defaultDate ?? today;

  const parsed = useMemo<ParsedQuickAdd>(() => resolved ?? parseQuickAdd(text, today, dateFormat), [text, resolved, today, dateFormat]);
  const pending = parsed.clarifications[0];

  const preview = parsed.title
    ? `${formatDate(parsed.date ?? fallbackDate, dateFormat)}${parsed.startTime ? ' · ' + formatTime(parsed.startTime, timeFormat) : ''}${parsed.date ? '' : ' (no date given)'}`
    : '';

  function commit(p: ParsedQuickAdd) {
    if (!p.title.trim() || p.clarifications.length > 0) return;
    const plan = addPlan(ctx, {
      title: p.title, kind: 'task', plan_date: p.date ?? fallbackDate, all_day: false, start_time: p.startTime, end_time: null,
      priority: p.priority, category: p.category,
    });
    toast(`Added “${plan.title}”`, { kind: 'success', detail: formatDate(plan.plan_date, dateFormat), action: { label: 'Undo', run: () => deletePlan(ctx, plan.id) } });
    setText(''); setResolved(null);
  }

  return (
    <div className="space-y-2">
      <form onSubmit={e => { e.preventDefault(); if (parsed.title && !pending) commit(parsed); }} className="flex gap-2">
        <div className="flex-1 relative">
          <TextInput aria-label="Quick add a plan" value={text} onChange={e => { setText(e.target.value); setResolved(null); }} enterKeyHint="done"
            placeholder={placeholder ?? 'Try "Submit report tomorrow at 10 am"'} autoCapitalize="sentences" maxLength={300} className="pr-10" />
          <Sparkles size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden />
        </div>
        <Button type="submit" disabled={!parsed.title || !!pending} aria-label="Add plan" icon={<CornerDownLeft size={18} />}>Add</Button>
      </form>

      {parsed.title && !pending && <p className="text-xs text-muted px-1" aria-live="polite">{parsed.title} → <strong className="text-ink">{preview}</strong>{parsed.priority ? ` · priority ${parsed.priority}` : ''}{parsed.category ? ` · #${parsed.category}` : ''}</p>}

      {pending && (
        <div role="group" aria-label="Clarify" className="rounded-md bg-accent-soft px-3 py-2.5 space-y-2">
          <p className="text-sm font-medium text-ink">{pending.question}</p>
          {pending.options.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {pending.options.map((o, i) => (
                <Chip key={o.label} onClick={() => {
                  const next = resolveClarification(parsed, 0, i);
                  setResolved(next);
                  if (next.clarifications.length === 0) commit(next);
                }}>{o.label}</Chip>
              ))}
            </div>
          ) : <Button size="sm" variant="secondary" onClick={() => setDetails(true)}>Choose a date…</Button>}
        </div>
      )}
      {parsed.title && !pending && <button type="button" className="press text-xs text-accent font-medium px-1 min-h-8" onClick={() => setDetails(true)}>More options…</button>}

      {details && (
        <PlanForm open={details} onClose={() => { setDetails(false); }} defaultDate={fallbackDate}
          defaults={{ title: parsed.title, plan_date: parsed.date ?? fallbackDate, start_time: parsed.startTime, priority: parsed.priority, category: parsed.category }} />
      )}
    </div>
  );
}
