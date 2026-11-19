import { useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, KeyRound, WifiOff } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { validateDisplayName, validateEmail, validatePassword } from '@/auth/validation';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Field';
import { Logo } from '@/features/shell/Logo';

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

type Mode = 'signIn' | 'signUp' | 'forgot';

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
      password: mode === 'signIn' ? (password ? null : 'Enter your password.') : validatePassword(password),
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
      }
    } finally { setBusy(false); }
  }

  if (mode === 'forgot') {
    return (
      <Frame title="Forgot your password?">
        <div className="text-center space-y-3">
          <KeyRound className="mx-auto text-accent" size={36} />
          <p>Password reset by email isn’t available in Daymark yet.</p>
          <p className="text-sm text-muted">Try any password you might have used. If you’re still signed in on another device, your data is safe there: you can change your password from <em>Settings → Account</em> on that device.</p>
          <Button block variant="secondary" onClick={() => go('signIn')}>Back to sign in</Button>
        </div>
      </Frame>
    );
  }

  const title = mode === 'signUp' ? 'Create your account' : 'Welcome back';
  const subtitle = mode === 'signUp' ? 'Your habits and journal, synced across your devices.' : 'Sign in to pick up where you left off.';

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
        <PasswordInput label="Password" value={password} onChange={setPassword} error={errors.password}
          autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'} />
        {mode === 'signUp' && <p className="text-xs text-muted -mt-2">At least 8 characters.</p>}
        {errors.form && <p role="alert" className="text-sm text-danger bg-danger-soft rounded-md px-3 py-2">{errors.form}</p>}
        <Button type="submit" block size="lg" loading={busy}>
          {mode === 'signUp' ? 'Create account' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-5 flex flex-col items-center gap-1 text-sm">
        {mode === 'signIn' && (<>
          <button type="button" className="press text-accent font-medium min-h-10 px-3" onClick={() => go('forgot')}>Forgot password?</button>
          <span className="text-muted">New here? <button type="button" className="press text-accent font-medium min-h-10 px-1" onClick={() => go('signUp')}>Create an account</button></span>
        </>)}
        {mode === 'signUp' && <span className="text-muted">Already have an account? <button type="button" className="press text-accent font-medium min-h-10 px-1" onClick={() => go('signIn')}>Sign in</button></span>}
      </div>
    </Frame>
  );
}
