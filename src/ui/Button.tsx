import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink hover:bg-accent-hover',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  soft: 'bg-accent-soft text-accent hover:bg-accent-soft/70',
  ghost: 'text-ink hover:bg-surface-2',
  danger: 'bg-danger text-accent-ink hover:opacity-90',
};
const SIZES: Record<Size, string> = {
  sm: 'min-h-9 px-3 text-sm rounded-md',
  md: 'min-h-11 px-4 text-base rounded-md',
  lg: 'min-h-12 px-5 text-base rounded-lg',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode; block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'primary', size = 'md', loading, icon, block, className, children, disabled, type = 'button', ...rest }, ref,
) {
  return (
    <button
      ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cn(
        'press inline-flex items-center justify-center gap-2 font-medium select-none',
        'disabled:opacity-50 disabled:pointer-events-none',
        VARIANTS[variant], SIZES[size], block && 'w-full', className,
      )}
      {...rest}
    >
      {loading ? <span className="size-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: 'ghost' | 'soft' | 'secondary' }>(
  function IconButton({ label, variant = 'ghost', className, children, type = 'button', ...rest }, ref) {
    return (
      <button
        ref={ref} type={type} aria-label={label} title={label}
        className={cn(
          'press inline-grid place-items-center size-11 rounded-full shrink-0',
          variant === 'ghost' && 'text-ink hover:bg-surface-2',
          variant === 'soft' && 'bg-accent-soft text-accent hover:bg-accent-soft/70',
          variant === 'secondary' && 'bg-surface border border-line-strong hover:bg-surface-2',
          className,
        )}
        {...rest}
      >{children}</button>
    );
  },
);
