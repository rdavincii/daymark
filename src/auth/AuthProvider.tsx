import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { friendlyAuthError } from './validation';

export interface AppUser { id: string; email: string }
export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'recovery';

interface AuthContextValue {
  status: AuthStatus;
  user: AppUser | null;
  /** true when we are using the remembered account because the server could not be reached */
  offlineSession: boolean;
  signUp(email: string, password: string, displayName: string): Promise<{ error?: string; needsConfirmation?: boolean }>;
  signIn(email: string, password: string): Promise<{ error?: string }>;
  signOut(opts?: { wipeLocal?: boolean }): Promise<void>;
  sendPasswordReset(email: string): Promise<{ error?: string }>;
  updatePassword(password: string): Promise<{ error?: string }>;
  deleteAccount(): Promise<{ error?: string }>;
  /** set by sign-out so the data layer knows to erase this device's copy */
  wipeRequested: React.MutableRefObject<string | null>;
}

const Ctx = createContext<AuthContextValue | null>(null);
const LAST_USER_KEY = 'daymark.lastUser';

const readLastUser = (): AppUser | null => {
  try { const v = localStorage.getItem(LAST_USER_KEY); return v ? (JSON.parse(v) as AppUser) : null; } catch { return null; }
};
const writeLastUser = (u: AppUser | null) => {
  try { if (u) localStorage.setItem(LAST_USER_KEY, JSON.stringify(u)); else localStorage.removeItem(LAST_USER_KEY); } catch { /* storage unavailable */ }
};
const toUser = (s: Session | null): AppUser | null => (s?.user ? { id: s.user.id, email: s.user.email ?? '' } : null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AppUser | null>(null);
  const [offlineSession, setOfflineSession] = useState(false);
  const wipeRequested = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) { setStatus('signedOut'); return; }
    let cancelled = false;

    (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (cancelled) return;
        const u = toUser(data.session);
        if (u) { setUser(u); writeLastUser(u); setStatus(s => (s === 'recovery' ? s : 'signedIn')); setOfflineSession(false); return; }
        if (error && /fetch|network|load failed/i.test(error.message)) throw error;
        setUser(null); setStatus(s => (s === 'recovery' ? s : 'signedOut'));
      } catch {
        // Could not reach the server (e.g. opened the installed app on a plane). Use the remembered
        // account so locally cached data stays available; the data layer syncs once we're back online.
        const last = readLastUser();
        if (cancelled) return;
        if (last) { setUser(last); setOfflineSession(true); setStatus('signedIn'); }
        else { setUser(null); setStatus('signedOut'); }
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { setUser(toUser(session)); setStatus('recovery'); return; }
      if (event === 'SIGNED_OUT') {
        // An involuntary sign-out (expired refresh token) keeps this device's cached data; an explicit one wipes it.
        setUser(null); setOfflineSession(false); setStatus('signedOut'); writeLastUser(null); return;
      }
      const u = toUser(session);
      if (u) { setUser(u); writeLastUser(u); setOfflineSession(false); setStatus(s => (s === 'recovery' ? s : 'signedIn')); }
    });
    return () => { cancelled = true; sub.subscription.unsubscribe(); };
  }, []);

  const signUp: AuthContextValue['signUp'] = useCallback(async (email, password, displayName) => {
    if (!supabase) return { error: 'The app is not connected to a database yet.' };
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: { data: displayName.trim() ? { display_name: displayName.trim() } : {}, emailRedirectTo: window.location.origin },
      });
      if (error) return { error: friendlyAuthError(error) };
      // With email confirmation on, an already-registered address comes back with no identities.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return { error: 'An account with this email already exists. Try signing in instead.' };
      }
      return { needsConfirmation: !data.session };
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, []);

  const signIn: AuthContextValue['signIn'] = useCallback(async (email, password) => {
    if (!supabase) return { error: 'The app is not connected to a database yet.' };
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      return error ? { error: friendlyAuthError(error) } : {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, []);

  const signOut: AuthContextValue['signOut'] = useCallback(async (opts) => {
    if (opts?.wipeLocal !== false) wipeRequested.current = user?.id ?? null;
    try { await supabase?.auth.signOut(); } catch { /* offline: fall through and clear local state */ }
    writeLastUser(null); setUser(null); setStatus('signedOut'); setOfflineSession(false);
  }, [user?.id]);

  const sendPasswordReset: AuthContextValue['sendPasswordReset'] = useCallback(async (email) => {
    if (!supabase) return { error: 'The app is not connected to a database yet.' };
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
      return error ? { error: friendlyAuthError(error) } : {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, []);

  const updatePassword: AuthContextValue['updatePassword'] = useCallback(async (password) => {
    if (!supabase) return { error: 'The app is not connected to a database yet.' };
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return { error: friendlyAuthError(error) };
      setStatus('signedIn');
      return {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, []);

  const deleteAccount: AuthContextValue['deleteAccount'] = useCallback(async () => {
    if (!supabase) return { error: 'The app is not connected to a database yet.' };
    try {
      const { error } = await supabase.rpc('delete_my_account');
      if (error) return { error: friendlyAuthError(error) };
      wipeRequested.current = user?.id ?? null;
      try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* the account no longer exists */ }
      writeLastUser(null); setUser(null); setStatus('signedOut');
      return {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, [user?.id]);

  const value = useMemo<AuthContextValue>(() => ({
    status, user, offlineSession, signUp, signIn, signOut, sendPasswordReset, updatePassword, deleteAccount, wipeRequested,
  }), [status, user, offlineSession, signUp, signIn, signOut, sendPasswordReset, updatePassword, deleteAccount]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
