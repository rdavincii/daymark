import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('bg-surface border border-line rounded-lg shadow-card', className)} {...rest} />;
}

export function Section({ title, action, children, className, id }: { title: string; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={cn('space-y-2', className)} aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 id={id ? `${id}-h` : undefined} className="text-sm font-semibold text-muted tracking-wide uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-8 px-4">
      {icon && <div className="mx-auto mb-3 size-12 rounded-full bg-accent-soft text-accent grid place-items-center">{icon}</div>}
      <p className="font-display font-semibold text-ink">{title}</p>
      {children && <p className="text-sm text-muted mt-1 max-w-xs mx-auto">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('dm-skeleton rounded-md', className)} aria-hidden />;
}
