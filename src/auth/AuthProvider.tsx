import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, onUnauthorized } from '@/lib/api';
import { friendlyAuthError } from './validation';

export interface AppUser { id: string; email: string }
export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

interface AuthContextValue {
  status: AuthStatus;
  user: AppUser | null;
  /** true when we are using the remembered account because the server could not be reached */
  offlineSession: boolean;
  signUp(email: string, password: string, displayName: string): Promise<{ error?: string }>;
  signIn(email: string, password: string): Promise<{ error?: string }>;
  signOut(opts?: { wipeLocal?: boolean }): Promise<void>;
  updatePassword(currentPassword: string, newPassword: string): Promise<{ error?: string }>;
  deleteAccount(password: string): Promise<{ error?: string }>;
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
const toUser = (v: unknown): AppUser | null => {
  const u = (v as { user?: { id?: unknown; email?: unknown } } | null)?.user;
  return u && typeof u.id === 'string' ? { id: u.id, email: typeof u.email === 'string' ? u.email : '' } : null;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AppUser | null>(null);
  const [offlineSession, setOfflineSession] = useState(false);
  const wipeRequested = useRef<string | null>(null);
  const offlineRef = useRef(false);
  offlineRef.current = offlineSession;

  const signedIn = useCallback((u: AppUser) => {
    setUser(u); writeLastUser(u); setOfflineSession(false); setStatus('signedIn');
  }, []);
  const signedOut = useCallback(() => {
    // An involuntary sign-out (expired session) keeps this device's cached data; an explicit one wipes it.
    setUser(null); setOfflineSession(false); setStatus('signedOut'); writeLastUser(null);
  }, []);

  const checkSession = useCallback(async (isStartup: boolean) => {
    try {
      const { body } = await api('/api/auth/session', { notifyUnauthorized: false });
      const u = toUser(body);
      if (u) signedIn(u); else signedOut();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { signedOut(); return; }
      // Could not reach the server (e.g. opened the installed app on a plane). Use the remembered
      // account so locally cached data stays available; the data layer syncs once we're back online.
      if (!isStartup) return;
      const last = readLastUser();
      if (last) { setUser(last); setOfflineSession(true); setStatus('signedIn'); }
      else { setUser(null); setStatus('signedOut'); }
    }
  }, [signedIn, signedOut]);

  useEffect(() => {
    void checkSession(true);
    // Running on the remembered account: confirm the session as soon as the connection is back.
    const onOnline = () => { if (offlineRef.current) void checkSession(false); };
    window.addEventListener('online', onOnline);
    const unsub = onUnauthorized(() => signedOut());
    return () => { window.removeEventListener('online', onOnline); unsub(); };
  }, [checkSession, signedOut]);

  const signUp: AuthContextValue['signUp'] = useCallback(async (email, password, displayName) => {
    try {
      const { body } = await api('/api/auth/signup', { method: 'POST', body: { email: email.trim(), password, displayName: displayName.trim() } });
      const u = toUser(body);
      if (!u) return { error: 'Something went wrong. Please try again.' };
      signedIn(u);
      return {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, [signedIn]);

  const signIn: AuthContextValue['signIn'] = useCallback(async (email, password) => {
    try {
      const { body } = await api('/api/auth/signin', { method: 'POST', body: { email: email.trim(), password }, notifyUnauthorized: false });
      const u = toUser(body);
      if (!u) return { error: 'Something went wrong. Please try again.' };
      signedIn(u);
      return {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, [signedIn]);

  const signOut: AuthContextValue['signOut'] = useCallback(async (opts) => {
    if (opts?.wipeLocal !== false) wipeRequested.current = user?.id ?? null;
    try { await api('/api/auth/signout', { method: 'POST', body: {} }); } catch { /* offline: fall through and clear local state */ }
    writeLastUser(null); setUser(null); setStatus('signedOut'); setOfflineSession(false);
  }, [user?.id]);

  const updatePassword: AuthContextValue['updatePassword'] = useCallback(async (currentPassword, newPassword) => {
    try {
      await api('/api/auth/password', { method: 'POST', body: { currentPassword, newPassword } });
      return {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, []);

  const deleteAccount: AuthContextValue['deleteAccount'] = useCallback(async (password) => {
    try {
      await api('/api/auth/delete-account', { method: 'POST', body: { password } });
      wipeRequested.current = user?.id ?? null;
      writeLastUser(null); setUser(null); setStatus('signedOut'); setOfflineSession(false);
      return {};
    } catch (e) { return { error: friendlyAuthError(e) }; }
  }, [user?.id]);

  const value = useMemo<AuthContextValue>(() => ({
    status, user, offlineSession, signUp, signIn, signOut, updatePassword, deleteAccount, wipeRequested,
  }), [status, user, offlineSession, signUp, signIn, signOut, updatePassword, deleteAccount]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
