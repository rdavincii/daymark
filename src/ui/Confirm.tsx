import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Sheet } from './Sheet';

interface Options { title: string; message?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }
const Ctx = createContext<((o: Options) => Promise<boolean>) | null>(null);

/** `const confirm = useConfirm(); if (await confirm({...})) ...` - for genuinely destructive actions only. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback((o: Options) => new Promise<boolean>(res => { resolver.current = res; setOpts(o); }), []);
  const done = (v: boolean) => { resolver.current?.(v); resolver.current = null; setOpts(null); };

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Sheet open={!!opts} onClose={() => done(false)} title={opts?.title ?? ''}
        footer={<div className="flex gap-3 justify-end">
          <Button variant="secondary" onClick={() => done(false)}>{opts?.cancelLabel ?? 'Cancel'}</Button>
          <Button variant={opts?.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{opts?.confirmLabel ?? 'Confirm'}</Button>
        </div>}>
        {opts?.message && <p className="text-muted">{opts.message}</p>}
      </Sheet>
    </Ctx.Provider>
  );
}

export function useConfirm() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConfirm must be used inside <ConfirmProvider>');
  return c;
}
