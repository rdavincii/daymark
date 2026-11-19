/** Input validation and friendly error text for the sign-in screens. */

export function validateEmail(email: string): string | null {
  const e = email.trim();
  if (!e) return 'Enter your email address.';
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return 'That doesn’t look like an email address.';
  return null;
}

export function validatePassword(pw: string): string | null {
  if (!pw) return 'Enter a password.';
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (pw.length > 72) return 'Use 72 characters or fewer.';
  if (/^\s+$/.test(pw)) return 'A password can’t be only spaces.';
  return null;
}

export function validateDisplayName(name: string): string | null {
  const n = name.trim();
  if (!n) return null; // optional
  if (n.length > 60) return 'Keep your name under 60 characters.';
  return null;
}

/** Messages the Daymark API writes for people (safe to show as-is), keyed by error code. */
const SERVER_MESSAGE_CODES = new Set([
  'invalid_email', 'weak_password', 'signup_closed', 'email_taken', 'invalid_credentials',
  'wrong_password', 'rate_limited', 'PGRST301', 'no_database',
]);

/** Turn API / network errors into plain language. Never echoes technical detail to the user. */
export function friendlyAuthError(err: unknown): string {
  const e = err as { message?: string; code?: string; status?: number } | null;
  const raw = e?.message ?? String(err ?? '');
  const m = raw.toLowerCase();
  if (err instanceof TypeError || /failed to fetch|network|load failed|fetch failed|timeout/.test(m)) return 'Can’t reach the server. Check your connection and try again.';
  if (e?.code && SERVER_MESSAGE_CODES.has(e.code) && raw) return raw;
  if (e?.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  if (e?.status !== undefined && e.status >= 500) return 'The server is having trouble right now. Please try again in a moment.';
  if (m.includes('invalid login credentials')) return 'Email or password is incorrect.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first. Check your inbox for the link we sent.';
  if (m.includes('user already registered') || m.includes('already been registered')) return 'An account with this email already exists. Try signing in instead.';
  if (m.includes('password should be at least') || m.includes('weak password')) return 'That password is too weak. Try a longer one.';
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes')) return 'Too many attempts. Please wait a minute and try again.';
  if (m.includes('same password') || m.includes('different from the old')) return 'Choose a password you haven’t used before on this account.';
  if (m.includes('signups not allowed') || m.includes('signup is disabled')) return 'Sign-ups are turned off for this project.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'That email address isn’t valid.';
  if (m.includes('jwt') || m.includes('session') || m.includes('refresh token')) return 'Your session has ended. Please sign in again.';
  if (m.includes('link') && (m.includes('expired') || m.includes('invalid'))) return 'That link has expired. Request a new one.';
  return 'Something went wrong. Please try again.';
}
