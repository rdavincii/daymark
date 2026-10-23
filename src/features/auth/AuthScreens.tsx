import { useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, MailCheck, WifiOff } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { validateDisplayName, validateEmail, validatePassword } from '@/auth/validation';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Field';
import { Logo } from '@/features/shell/Logo';
import { isConfigured, looksLikeSecretKey } from '@/lib/env';

function Frame({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh grid place-items-center px-5 py-10 pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-8">
          <Logo size={56} />
          <h1 className="font-display text-3xl font-semibold mt-4">{title}</h1>
          {subtitle && <p className="text-muted mt-2">{subtitle}</p>}
        </div>
        <div className="bg-surface border border-line rounded-xl shadow-card p-5">{children}</div>
        <p className="text-xs text-muted text-center mt-6">Small actions, repeated consistently, create meaningful progress.</p>
      </div>
    </div>
  );
}

function PasswordInput({ label, value, onChange, error, autoComplete }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <TextInput label={label} type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} error={error}
        autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="pr-12" />
      <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}
        className="press absolute right-1 top-[1.85rem] size-10 grid place-items-center text-muted">
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

type Mode = 'signIn' | 'signUp' | 'forgot' | 'checkEmail' | 'resetSent';

export function AuthScreen() {
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string | null; email?: string | null; password?: string | null; form?: string | null }>({});
  const [busy, setBusy] = useState(false);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const go = (m: Mode) => { setMode(m); setErrors({}); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs = {
      name: mode === 'signUp' ? validateDisplayName(name) : null,
      email: validateEmail(email),
      password: mode === 'forgot' ? null : mode === 'signIn' ? (password ? null : 'Enter your password.') : validatePassword(password),
    };
    if (errs.name || errs.email || errs.password) { setErrors(errs); return; }
    setErrors({}); setBusy(true);
    try {
      if (mode === 'signIn') {
        const r = await auth.signIn(email, password);
        if (r.error) setErrors({ form: r.error });
      } else if (mode === 'signUp') {
        const r = await auth.signUp(email, password, name);
        if (r.error) setErrors({ form: r.error });
        else if (r.needsConfirmation) go('checkEmail');
      } else if (mode === 'forgot') {
        const r = await auth.sendPasswordReset(email);
        if (r.error) setErrors({ form: r.error }); else go('resetSent');
      }
    } finally { setBusy(false); }
  }

  if (mode === 'checkEmail') {
    return (
      <Frame title="Check your email">
        <div className="text-center space-y-3">
          <MailCheck className="mx-auto text-accent" size={36} />
          <p>We sent a confirmation link to <strong className="break-all">{email}</strong>.</p>
          <p className="text-sm text-muted">Open it on this device, then come back and sign in. If it doesn't arrive in a few minutes, check your spam folder.</p>
          <Button block variant="secondary" onClick={() => go('signIn')}>Back to sign in</Button>
        </div>
      </Frame>
    );
  }
  if (mode === 'resetSent') {
    return (
      <Frame title="Check your email">
        <div className="text-center space-y-3">
          <MailCheck className="mx-auto text-accent" size={36} />
          <p>If an account exists for <strong className="break-all">{email}</strong>, a reset link is on its way.</p>
          <p className="text-sm text-muted">Open the link on this device to choose a new password.</p>
          <Button block variant="secondary" onClick={() => go('signIn')}>Back to sign in</Button>
        </div>
      </Frame>
    );
  }

  const title = mode === 'signUp' ? 'Create your account' : mode === 'forgot' ? 'Reset password' : 'Welcome back';
  const subtitle = mode === 'signUp' ? 'Your habits and journal, synced across your devices.' : mode === 'forgot' ? 'We’ll email you a link to choose a new one.' : 'Sign in to pick up where you left off.';

  return (
    <Frame title={title} subtitle={subtitle}>
      {offline && (
        <p role="status" className="flex items-center gap-2 text-sm text-warn bg-warn-soft rounded-md px-3 py-2 mb-4"><WifiOff size={16} /> You’re offline. Connect to sign in.</p>
      )}
      <form onSubmit={submit} noValidate className="space-y-4">
        {mode === 'signUp' && (
          <TextInput label="Your name (optional)" value={name} onChange={e => setName(e.target.value)} error={errors.name} autoComplete="given-name" maxLength={60} />
        )}
        <TextInput label="Email" type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} error={errors.email}
          autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        {mode !== 'forgot' && (
          <PasswordInput label="Password" value={password} onChange={setPassword} error={errors.password}
            autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'} />
        )}
        {mode === 'signUp' && <p className="text-xs text-muted -mt-2">At least 8 characters.</p>}
        {errors.form && <p role="alert" className="text-sm text-danger bg-danger-soft rounded-md px-3 py-2">{errors.form}</p>}
        <Button type="submit" block size="lg" loading={busy}>
          {mode === 'signUp' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-5 flex flex-col items-center gap-1 text-sm">
        {mode === 'signIn' && (<>
          <button type="button" className="press text-accent font-medium min-h-10 px-3" onClick={() => go('forgot')}>Forgot password?</button>
          <span className="text-muted">New here? <button type="button" className="press text-accent font-medium min-h-10 px-1" onClick={() => go('signUp')}>Create an account</button></span>
        </>)}
        {mode === 'signUp' && <span className="text-muted">Already have an account? <button type="button" className="press text-accent font-medium min-h-10 px-1" onClick={() => go('signIn')}>Sign in</button></span>}
        {mode === 'forgot' && <button type="button" className="press text-accent font-medium min-h-10 px-3" onClick={() => go('signIn')}>Back to sign in</button>}
      </div>
    </Frame>
  );
}

/** Shown after following a password-reset email link. */
export function ResetPasswordScreen() {
  const auth = useAuth();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<{ pw?: string | null; pw2?: string | null; form?: string | null }>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const e1 = validatePassword(pw);
    const e2 = pw !== pw2 ? 'The two passwords don’t match.' : null;
    if (e1 || e2) { setErr({ pw: e1, pw2: e2 }); return; }
    setBusy(true);
    const r = await auth.updatePassword(pw);
    setBusy(false);
    if (r.error) setErr({ form: r.error });
  }
  return (
    <Frame title="Choose a new password">
      <form onSubmit={submit} noValidate className="space-y-4">
        <PasswordInput label="New password" value={pw} onChange={setPw} error={err.pw} autoComplete="new-password" />
        <PasswordInput label="Confirm new password" value={pw2} onChange={setPw2} error={err.pw2} autoComplete="new-password" />
        {err.form && <p role="alert" className="text-sm text-danger bg-danger-soft rounded-md px-3 py-2">{err.form}</p>}
        <Button type="submit" block size="lg" loading={busy}>Save password</Button>
      </form>
    </Frame>
  );
}

/** Shown when the Supabase keys have not been provided (or a secret key was pasted by mistake). */
export function SetupScreen() {
  return (
    <Frame title="Almost ready" subtitle="Daymark needs to know where your database lives.">
      <div className="space-y-3 text-sm">
        {looksLikeSecretKey ? (
          <p role="alert" className="text-danger bg-danger-soft rounded-md px-3 py-2">
            The key you configured is a <strong>secret</strong> key. Secret keys must never be used in a web app. Replace it with the <strong>publishable</strong> key (it starts with <code>sb_publishable_</code>) and rebuild.
          </p>
        ) : !isConfigured ? (
          <>
            <p>The two settings below are missing. Create a file called <code className="bg-surface-2 px-1.5 py-0.5 rounded">.env.local</code> in the project folder with:</p>
            <pre className="bg-surface-2 rounded-md p-3 overflow-x-auto text-xs">{`VITE_SUPABASE_URL=https://xxxx.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`}</pre>
            <p className="text-muted">Then stop and restart <code>npm run dev</code>. On Cloudflare, add the same two names under <em>Settings → Variables and secrets</em> and redeploy. The step-by-step guide is in <code>docs/DEPLOYMENT.md</code>.</p>
          </>
        ) : null}
      </div>
    </Frame>
  );
}
