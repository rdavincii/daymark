import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

const CONTROL = 'w-full bg-surface text-ink border border-line-strong rounded-md px-3 min-h-11 placeholder:text-muted/80 focus-visible:outline-2 focus-visible:outline-accent aria-[invalid=true]:border-danger';

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">{label}</label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

interface TextProps extends InputHTMLAttributes<HTMLInputElement> { label?: string; hint?: string; error?: string | null }
export const TextInput = forwardRef<HTMLInputElement, TextProps>(function TextInput({ label, hint, error, className, id, ...rest }, ref) {
  const auto = useId(); const iid = id ?? auto;
  const input = <input ref={ref} id={iid} aria-invalid={!!error || undefined} aria-describedby={error ? `${iid}-e` : undefined} className={cn(CONTROL, className)} {...rest} />;
  if (!label) return input;
  return <Field label={label} hint={hint} error={error} htmlFor={iid}>{input}</Field>;
});

interface AreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> { label?: string; hint?: string; error?: string | null }
export const TextArea = forwardRef<HTMLTextAreaElement, AreaProps>(function TextArea({ label, hint, error, className, id, rows = 3, ...rest }, ref) {
  const auto = useId(); const iid = id ?? auto;
  const input = <textarea ref={ref} id={iid} rows={rows} aria-invalid={!!error || undefined} className={cn(CONTROL, 'py-2.5 leading-relaxed resize-y', className)} {...rest} />;
  if (!label) return input;
  return <Field label={label} hint={hint} error={error} htmlFor={iid}>{input}</Field>;
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> { label?: string; hint?: string }
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, hint, className, id, children, ...rest }, ref) {
  const auto = useId(); const iid = id ?? auto;
  const sel = <select ref={ref} id={iid} className={cn(CONTROL, 'appearance-auto pr-8', className)} {...rest}>{children}</select>;
  if (!label) return sel;
  return <Field label={label} hint={hint} htmlFor={iid}>{sel}</Field>;
});

/** An on/off switch. */
export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={cn('flex items-center justify-between gap-4 min-h-11', disabled && 'opacity-50')}>
      <div className="min-w-0">
        <label htmlFor={id} className="block text-ink font-medium">{label}</label>
        {description && <p className="text-xs text-muted mt-0.5">{description}</p>}
      </div>
      <button
        id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative shrink-0 w-12 h-7 rounded-full transition-colors press', checked ? 'bg-accent' : 'bg-line-strong/60')}
      >
        <span className={cn('absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform duration-200', checked && 'translate-x-5')} />
      </button>
    </div>
  );
}

/** A row of mutually exclusive options. */
export function Segmented<T extends string | number>({ value, onChange, options, label, className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; aria?: string }[]; label: string; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex w-full p-1 gap-1 rounded-lg bg-surface-2', className)}>
      {options.map(o => (
        <button
          key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} aria-label={o.aria}
          onClick={() => onChange(o.value)}
          className={cn('press flex-1 min-h-9 px-2 rounded-md text-sm font-medium transition-colors',
            o.value === value ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}
        >{o.label}</button>
      ))}
    </div>
  );
}

export function Chip({ selected, onClick, children, className, ...rest }: { selected?: boolean; onClick?: () => void; children: ReactNode; className?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
      className={cn('press inline-flex items-center gap-1.5 min-h-9 px-3 rounded-full text-sm border transition-colors',
        selected ? 'bg-accent text-accent-ink border-accent' : 'bg-surface text-ink border-line-strong hover:bg-surface-2', className)}
      {...rest}>{children}</button>
  );
}
