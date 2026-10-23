import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { SyncEngine, type SyncStatus } from './engine';
import { IdbStorage } from './storage';
import { createSupabaseRemote } from './remote';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import type { TableMap, TableName } from '@/types/db';

const EngineCtx = createContext<SyncEngine | null>(null);

const POLL_MS = 60_000;

/**
 * Creates the data engine for the signed-in user and keeps it syncing:
 * at start-up, when the connection returns, when the app becomes visible again, every minute
 * while visible, and (optionally) the moment another device changes something (Realtime).
 */
export function DataProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const auth = useAuth();
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    const storage = new IdbStorage(userId);
    const eng = new SyncEngine({
      userId, storage,
      remote: supabase ? createSupabaseRemote(supabase) : failRemote,
    });

    eng.init().then(() => {
      if (disposed) return;
      setEngine(eng);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) eng.setBrowserOnline(false);
      else void eng.sync();
    }).catch(e => { if (!disposed) setFailed(e instanceof Error ? e.message : String(e)); });

    const onOnline = () => eng.setBrowserOnline(true);
    const onOffline = () => eng.setBrowserOnline(false);
    const onVisible = () => { if (document.visibilityState === 'visible') eng.requestSync(0); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') eng.requestSync(0); }, POLL_MS);

    // Realtime: when another device saves, pull straight away. Purely an accelerator: if it is
    // unavailable, the polling above still keeps devices in step.
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      try {
        channel = supabase.channel(`daymark-${userId}`);
        for (const t of ['habits', 'habit_completions', 'plans', 'gratitude_entries', 'journal_entries', 'daily_checkins', 'profiles'] as const) {
          channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => eng.requestSync(300));
        }
        channel.subscribe();
      } catch { channel = null; }
    }

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(poll);
      if (channel && supabase) void supabase.removeChannel(channel);
      // Explicit sign-out: erase this device's copy of the account. Otherwise just close.
      if (auth.wipeRequested.current === userId) {
        auth.wipeRequested.current = null;
        void eng.clearLocal().finally(() => eng.destroy());
      } else eng.destroy();
      setEngine(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  if (failed) {
    return (
      <div className="min-h-dvh grid place-items-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="font-display text-xl mb-2">Can’t open local storage</h1>
          <p className="text-muted">Daymark needs browser storage to keep your data on this device. If you are in a private window, try a normal one. ({failed})</p>
        </div>
      </div>
    );
  }
  if (!engine) return <LoadingScreen />;
  return <EngineCtx.Provider value={engine}>{children}</EngineCtx.Provider>;
}

const failRemote = {
  async insert() { return { ok: false as const, error: { kind: 'auth' as const, message: 'Not connected' } }; },
  async update() { return { ok: false as const, error: { kind: 'auth' as const, message: 'Not connected' } }; },
  async fetchById() { return { ok: false as const, error: { kind: 'auth' as const, message: 'Not connected' } }; },
  async pull() { return { ok: false as const, error: { kind: 'auth' as const, message: 'Not connected' } }; },
};

export function LoadingScreen() {
  return (
    <div className="min-h-dvh grid place-items-center bg-bg" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3 text-muted">
        <div className="size-10 rounded-full border-2 border-line border-t-accent animate-spin" />
        <span className="text-sm">Opening Daymark…</span>
      </div>
    </div>
  );
}

export function useEngine(): SyncEngine {
  const e = useContext(EngineCtx);
  if (!e) throw new Error('useEngine must be used inside <DataProvider>');
  return e;
}

/** Live (non-deleted) rows of a table. Re-renders only when that table changes. */
export function useRows<T extends TableName>(table: T): readonly TableMap[T][] {
  const engine = useEngine();
  return useSyncExternalStore(
    cb => engine.subscribeTable(table, cb),
    () => engine.rows(table),
  );
}

export function useSyncStatus(): SyncStatus {
  const engine = useEngine();
  return useSyncExternalStore(engine.subscribe, () => engine.getStatus());
}
