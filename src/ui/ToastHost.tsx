import { useEffect, useState } from 'react';
import { CheckCircle2, Info, Sparkles, TriangleAlert, X } from 'lucide-react';
import { dismissToast, subscribeToasts, type ToastMessage } from '@/lib/toast';
import { cn } from '@/lib/cn';

export function ToastHost() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  useEffect(() => subscribeToasts(setItems), []);
  return (
    <div aria-live="polite" className="fixed inset-x-0 z-[60] pointer-events-none flex flex-col items-center gap-2 px-4 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom)+0.75rem)] md:bottom-6">
      {items.map(t => (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
          className={cn('dm-rise pointer-events-auto w-full max-w-sm flex items-start gap-3 rounded-lg border px-4 py-3 shadow-pop bg-surface',
            t.kind === 'error' ? 'border-danger' : t.kind === 'reward' ? 'border-accent' : 'border-line')}>
          <span className={cn('mt-0.5 shrink-0', t.kind === 'error' ? 'text-danger' : 'text-accent')}>
            {t.kind === 'error' ? <TriangleAlert size={20} /> : t.kind === 'reward' ? <Sparkles size={20} /> : t.kind === 'success' ? <CheckCircle2 size={20} /> : <Info size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-ink leading-snug">{t.text}</p>
            {t.detail && <p className="text-sm text-muted mt-0.5">{t.detail}</p>}
          </div>
          {t.action && <button className="press text-sm font-semibold text-accent min-h-9 px-2 -my-1" onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button>}
          <button aria-label="Dismiss" className="press -mr-2 -my-1 size-9 grid place-items-center text-muted" onClick={() => dismissToast(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}
