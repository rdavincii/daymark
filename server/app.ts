/**
 * Daymark API: email + password accounts and the sync endpoints, backed by Cloudflare D1.
 * Mounted at /api/* by functions/api/[[path]].ts (Cloudflare Pages Functions).
 *
 * Security model
 *  - Sessions are random 256-bit tokens in an HttpOnly, Secure, SameSite=Lax cookie. Only a
 *    SHA-256 of the token is stored, so a database leak does not leak live sessions.
 *  - Every request must carry `X-Requested-With: daymark`. Browsers won't let another site add
 *    that header without a CORS preflight (which we never approve), which blocks CSRF.
 *  - Every data query is scoped to the signed-in user's id; there is no way to name another
 *    user's rows. This replaces Postgres Row Level Security.
 */
import type { D1Database, D1PreparedStatement } from './d1';
import { burnPasswordCheck, hashPassword, newToken, sha256Hex, verifyPassword } from './crypto';
import { TABLES, UUID_RE, ValidationError, applyPatch, buildInsert, isTable, type TableName } from './tables';

export interface Env {
  DB: D1Database;
  /** Optional comma-separated list of emails allowed to create accounts. Unset = anyone. */
  ALLOWED_EMAILS?: string;
}

const COOKIE = '__Host-daymark_session';
const SESSION_DAYS = 90;
const DAY = 86_400_000;
const MAX_BODY = 256 * 1024;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) throw new HttpError(413, 'too_large', 'Request too large.');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'too_large', 'Request too large.');
  try {
    const v = JSON.parse(text || '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch { throw new HttpError(400, 'bad_json', 'Malformed request.'); }
}

function cookieValue(req: Request, name: string): string | null {
  const raw = req.headers.get('cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const sessionCookie = (token: string, maxAgeSec: number) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

const normEmail = (e: unknown) => (typeof e === 'string' ? e.trim().toLowerCase() : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function checkPassword(pw: unknown): string {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'weak_password', 'Use at least 8 characters.');
  if (pw.length > 72) throw new HttpError(400, 'weak_password', 'Use 72 characters or fewer.');
  if (/^\s+$/.test(pw)) throw new HttpError(400, 'weak_password', 'A password can’t be only spaces.');
  return pw;
}

const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';

/** Fixed-window counter. Returns true when the key is over its limit. */
async function throttle(db: D1Database, key: string, limit: number, windowMs: number, now: number): Promise<boolean> {
  const row = await db.prepare(
    `INSERT INTO auth_throttle (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
     RETURNING count`,
  ).bind(key, now, now - windowMs).first<{ count: number }>();
  return (row?.count ?? 0) > limit;
}
async function isThrottled(db: D1Database, key: string, limit: number, windowMs: number, now: number): Promise<boolean> {
  const row = await db.prepare('SELECT count, window_start FROM auth_throttle WHERE key = ?1').bind(key).first<{ count: number; window_start: number }>();
  return !!row && row.window_start >= now - windowMs && row.count >= limit;
}
const TOO_MANY = () => new HttpError(429, 'rate_limited', 'Too many attempts. Please wait a few minutes and try again.');

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------
interface SessionUser { id: string; email: string; tokenHash: string; refresh?: string }

async function createSession(db: D1Database, userId: string, req: Request, now: number): Promise<string> {
  const token = newToken();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, refreshed_at, user_agent) VALUES (?1, ?2, ?3, ?4, ?3, ?5)')
    .bind(await sha256Hex(token), userId, now, now + SESSION_DAYS * DAY, (req.headers.get('user-agent') ?? '').slice(0, 200)).run();
  return token;
}

async function currentUser(db: D1Database, req: Request, now: number): Promise<SessionUser | null> {
  const token = cookieValue(req, COOKIE);
  if (!token || token.length > 100) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db.prepare(
    'SELECT s.user_id AS id, u.email AS email, s.expires_at AS expires_at, s.refreshed_at AS refreshed_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1',
  ).bind(tokenHash).first<{ id: string; email: string; expires_at: number; refreshed_at: number }>();
  if (!row) return null;
  if (row.expires_at <= now) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(tokenHash).run();
    return null;
  }
  const user: SessionUser = { id: row.id, email: row.email, tokenHash };
  // Sliding expiry: anyone who opens the app at least once every 90 days stays signed in.
  if (now - row.refreshed_at > DAY) {
    await db.prepare('UPDATE sessions SET expires_at = ?1, refreshed_at = ?2 WHERE token_hash = ?3').bind(now + SESSION_DAYS * DAY, now, tokenHash).run();
    user.refresh = sessionCookie(token, SESSION_DAYS * 86_400);
  }
  return user;
}

async function requireUser(db: D1Database, req: Request, now: number): Promise<SessionUser> {
  const u = await currentUser(db, req, now);
  if (!u) throw new HttpError(401, 'PGRST301', 'Your session has ended. Please sign in again.');
  return u;
}

const publicUser = (u: { id: string; email: string }) => ({ id: u.id, email: u.email });

// ---------------------------------------------------------------------------
// auth routes
// ---------------------------------------------------------------------------
async function signUp(env: Env, req: Request, now: number): Promise<Response> {
  const body = await readJson(req);
  const email = normEmail(body.email);
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new HttpError(400, 'invalid_email', 'That doesn’t look like an email address.');
  const password = checkPassword(body.password);
  const allow = (env.ALLOWED_EMAILS ?? '').split(',').map(normEmail).filter(Boolean);
  if (allow.length && !allow.includes(email)) throw new HttpError(403, 'signup_closed', 'Sign-ups are turned off for this app.');
  if (await throttle(env.DB, `signup:${clientIp(req)}`, 10, 60 * 60_000, now)) throw TOO_MANY();

  const existing = await env.DB.prepare('SELECT 1 FROM users WHERE email = ?1').bind(email).first();
  if (existing) throw new HttpError(409, 'email_taken', 'An account with this email already exists. Try signing in instead.');

  const id = crypto.randomUUID();
  const nowIso = new Date(now).toISOString();
  const rawName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const displayName = [...(rawName || email.split('@')[0] || 'Friend')].slice(0, 60).join('');
  const profile = buildInsert('profiles', { display_name: displayName });
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email, password_hash, created_at, password_changed_at) VALUES (?1, ?2, ?3, ?4, ?4)')
        .bind(id, email, await hashPassword(password), nowIso),
      env.DB.prepare('INSERT INTO records (tbl, id, user_id, nk, data, created_at, updated_at, version) VALUES (?1, ?2, ?2, NULL, ?3, ?4, ?4, 1)')
        .bind('profiles', id, JSON.stringify(profile), nowIso),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) throw new HttpError(409, 'email_taken', 'An account with this email already exists. Try signing in instead.');
    throw e;
  }
  const token = await createSession(env.DB, id, req, now);
  return json({ user: { id, email } }, 201, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86_400) });
}

async function signIn(env: Env, req: Request, now: number): Promise<Response> {
  const body = await readJson(req);
  const email = normEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const WINDOW = 15 * 60_000;
  if (await isThrottled(env.DB, `signin:${email}`, 10, WINDOW, now) || await isThrottled(env.DB, `signin-ip:${clientIp(req)}`, 50, WINDOW, now)) throw TOO_MANY();

  const user = await env.DB.prepare('SELECT id, email, password_hash FROM users WHERE email = ?1').bind(email).first<{ id: string; email: string; password_hash: string }>();
  const ok = user ? await verifyPassword(password, user.password_hash) : await burnPasswordCheck(password);
  if (!user || !ok) {
    await throttle(env.DB, `signin:${email}`, 10, WINDOW, now);
    await throttle(env.DB, `signin-ip:${clientIp(req)}`, 50, WINDOW, now);
    throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect.');
  }
  await env.DB.prepare('DELETE FROM auth_throttle WHERE key = ?1').bind(`signin:${email}`).run();
  const token = await createSession(env.DB, user.id, req, now);
  return json({ user: publicUser(user) }, 200, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86_400) });
}

async function signOut(env: Env, req: Request): Promise<Response> {
  const token = cookieValue(req, COOKIE);
  if (token && token.length <= 100) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(await sha256Hex(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}

async function confirmPassword(env: Env, u: SessionUser, password: unknown, now: number) {
  if (await throttle(env.DB, `confirm:${u.id}`, 10, 15 * 60_000, now)) throw TOO_MANY();
  const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?1').bind(u.id).first<{ password_hash: string }>();
  if (!row || typeof password !== 'string' || !(await verifyPassword(password, row.password_hash))) {
    throw new HttpError(403, 'wrong_password', 'Your current password is incorrect.');
  }
}

async function changePassword(env: Env, req: Request, now: number): Promise<Response> {
  const u = await requireUser(env.DB, req, now);
  const body = await readJson(req);
  const next = checkPassword(body.newPassword);
  await confirmPassword(env, u, body.currentPassword, now);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?1, password_changed_at = ?2 WHERE id = ?3').bind(await hashPassword(next), new Date(now).toISOString(), u.id),
    // Sign out every other device; keep this one.
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND token_hash <> ?2').bind(u.id, u.tokenHash),
  ]);
  return json({ ok: true });
}

async function deleteAccount(env: Env, req: Request, now: number): Promise<Response> {
  const u = await requireUser(env.DB, req, now);
  const body = await readJson(req);
  await confirmPassword(env, u, body.password, now);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records WHERE user_id = ?1').bind(u.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(u.id),
    env.DB.prepare('DELETE FROM auth_throttle WHERE key = ?1').bind(`confirm:${u.id}`),
    env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(u.id),
  ]);
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}

// ---------------------------------------------------------------------------
// data routes (the sync "Remote")
// ---------------------------------------------------------------------------
interface RecordRow { tbl: string; id: string; user_id: string; data: string; created_at: string; updated_at: string; version: number }

function toApiRow(table: TableName, r: RecordRow): Record<string, unknown> {
  const data = JSON.parse(r.data) as Record<string, unknown>;
  return {
    ...data,
    id: r.id,
    ...(TABLES[table].hasUserId ? { user_id: r.user_id } : {}),
    created_at: r.created_at,
    updated_at: r.updated_at,
    version: r.version,
  };
}

const SELECT_COLS = 'tbl, id, user_id, data, created_at, updated_at, version';

async function getRecord(db: D1Database, userId: string, table: TableName, id: string): Promise<RecordRow | null> {
  return db.prepare(`SELECT ${SELECT_COLS} FROM records WHERE tbl = ?1 AND id = ?2 AND user_id = ?3`).bind(table, id, userId).first<RecordRow>();
}

const isUnique = (e: unknown) => /UNIQUE constraint failed|SQLITE_CONSTRAINT_(PRIMARYKEY|UNIQUE)/i.test(String((e as Error)?.message ?? e));
const DUPLICATE = () => new HttpError(409, '23505', 'duplicate key value violates unique constraint');

async function insertRecord(env: Env, u: SessionUser, table: TableName, req: Request, now: number): Promise<Response> {
  const input = await readJson(req);
  const id = typeof input.id === 'string' ? input.id.toLowerCase() : '';
  if (!UUID_RE.test(id)) throw new ValidationError(`${table}.id: must be a UUID`, '22P02');
  const spec = TABLES[table];
  if (table === 'profiles' && id !== u.id) throw new HttpError(403, '42501', 'new row violates row-level security policy');
  if (spec.hasUserId && input.user_id !== undefined && input.user_id !== u.id) throw new HttpError(403, '42501', 'new row violates row-level security policy');

  const row = buildInsert(table, input);
  if (table === 'habit_completions') {
    // The habit must exist and belong to this same user (was a composite foreign key).
    const habit = await getRecord(env.DB, u.id, 'habits', String(row.habit_id));
    if (!habit) throw new ValidationError('habit_completions.habit_id: habit not found', '23503');
  }
  const nowIso = new Date(now).toISOString();
  const clientCreated = typeof input.created_at === 'string' ? Date.parse(input.created_at) : NaN;
  const createdAt = Number.isNaN(clientCreated) ? nowIso : new Date(Math.min(clientCreated, now)).toISOString();
  const nk = spec.naturalKey ? spec.naturalKey(row) : null;
  try {
    const saved = await env.DB.prepare(
      `INSERT INTO records (tbl, id, user_id, nk, data, created_at, updated_at, version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1) RETURNING ${SELECT_COLS}`,
    ).bind(table, id, u.id, nk, JSON.stringify(row), createdAt, nowIso).first<RecordRow>();
    return json(toApiRow(table, saved!), 201);
  } catch (e) {
    if (isUnique(e)) throw DUPLICATE();
    throw e;
  }
}

async function updateRecord(env: Env, u: SessionUser, table: TableName, id: string, req: Request, now: number): Promise<Response> {
  const body = await readJson(req);
  const patch = body.patch;
  const baseVersion = body.baseVersion;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Number.isInteger(baseVersion)) throw new HttpError(400, 'bad_request', 'Malformed update.');
  const spec = TABLES[table];
  if (spec.appendOnly) throw new HttpError(403, '42501', `${table} records cannot be changed`);

  const cur = await getRecord(env.DB, u.id, table, id);
  if (!cur || cur.version !== baseVersion) return json({ row: null });   // someone else changed it first

  const next = applyPatch(table, JSON.parse(cur.data), patch as Record<string, unknown>);
  const updatedAt = new Date(Math.max(now, Date.parse(cur.updated_at) + 1)).toISOString();
  const nk = spec.naturalKey ? spec.naturalKey(next) : null;
  let saved: RecordRow | null;
  try {
    // The version check in the WHERE clause makes this atomic: if another device won the race, nothing is written.
    saved = await env.DB.prepare(
      `UPDATE records SET data = ?1, nk = ?2, updated_at = ?3, version = version + 1
       WHERE tbl = ?4 AND id = ?5 AND user_id = ?6 AND version = ?7 RETURNING ${SELECT_COLS}`,
    ).bind(JSON.stringify(next), nk, updatedAt, table, id, u.id, baseVersion).first<RecordRow>();
  } catch (e) {
    if (isUnique(e)) throw DUPLICATE();
    throw e;
  }
  if (!saved) return json({ row: null });

  if (table === 'habits' && next.deleted_at) {
    // Deleting a habit tombstones its history too, so other devices drop it.
    await env.DB.prepare(
      `UPDATE records SET
         data = json_set(data, '$.deleted_at', ?1, '$.note', json('null'), '$.value', json('null')),
         updated_at = ?1, version = version + 1
       WHERE user_id = ?2 AND tbl = 'habit_completions' AND json_extract(data, '$.habit_id') = ?3
         AND json_extract(data, '$.deleted_at') IS NULL`,
    ).bind(updatedAt, u.id, id).run();
  }
  return json({ row: toApiRow(table, saved) });
}

async function fetchRecord(env: Env, u: SessionUser, table: TableName, id: string): Promise<Response> {
  const r = await getRecord(env.DB, u.id, table, id);
  return json({ row: r ? toApiRow(table, r) : null });
}

async function pullRecords(env: Env, u: SessionUser, table: TableName, url: URL): Promise<Response> {
  const sinceRaw = url.searchParams.get('since');
  const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset') ?? 0)) || 0);
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(url.searchParams.get('limit') ?? 1000)) || 1000));
  let stmt: D1PreparedStatement;
  if (sinceRaw) {
    const t = Date.parse(sinceRaw);
    if (Number.isNaN(t)) throw new HttpError(400, 'bad_request', 'Bad since.');
    stmt = env.DB.prepare(`SELECT ${SELECT_COLS} FROM records WHERE user_id = ?1 AND tbl = ?2 AND updated_at >= ?3 ORDER BY updated_at, id LIMIT ?4 OFFSET ?5`)
      .bind(u.id, table, new Date(t).toISOString(), limit, offset);
  } else {
    stmt = env.DB.prepare(`SELECT ${SELECT_COLS} FROM records WHERE user_id = ?1 AND tbl = ?2 ORDER BY updated_at, id LIMIT ?3 OFFSET ?4`)
      .bind(u.id, table, limit, offset);
  }
  const { results } = await stmt.all<RecordRow>();
  return json({ rows: results.map(r => toApiRow(table, r)) });
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
export async function handleApi(req: Request, env: Env, now = Date.now()): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method.toUpperCase();
  try {
    if (path === '/api/health') return json({ ok: true });
    if (req.headers.get('x-requested-with') !== 'daymark') throw new HttpError(403, 'csrf', 'Missing request header.');
    if (method !== 'GET' && !(req.headers.get('content-type') ?? '').includes('application/json')) throw new HttpError(415, 'bad_request', 'Expected JSON.');
    if (!env.DB) throw new HttpError(503, 'no_database', 'The database is not connected.');

    // auth
    if (path === '/api/auth/session' && method === 'GET') {
      const u = await currentUser(env.DB, req, now);
      if (!u) return json({ user: null }, 401, { 'set-cookie': clearCookie() });
      return json({ user: publicUser(u) }, 200, u.refresh ? { 'set-cookie': u.refresh } : {});
    }
    if (path === '/api/auth/signup' && method === 'POST') return await signUp(env, req, now);
    if (path === '/api/auth/signin' && method === 'POST') return await signIn(env, req, now);
    if (path === '/api/auth/signout' && method === 'POST') return await signOut(env, req);
    if (path === '/api/auth/password' && method === 'POST') return await changePassword(env, req, now);
    if (path === '/api/auth/delete-account' && method === 'POST') return await deleteAccount(env, req, now);

    // data
    const m = /^\/api\/data\/([a-z_]+)(?:\/([0-9a-fA-F-]{36}))?$/.exec(path);
    if (m && isTable(m[1]!)) {
      const table = m[1] as TableName;
      const id = m[2]?.toLowerCase();
      const u = await requireUser(env.DB, req, now);
      const withRefresh = (r: Response) => { if (u.refresh) r.headers.append('set-cookie', u.refresh); return r; };
      if (!id && method === 'GET') return withRefresh(await pullRecords(env, u, table, url));
      if (!id && method === 'POST') return withRefresh(await insertRecord(env, u, table, req, now));
      if (id && method === 'GET') return withRefresh(await fetchRecord(env, u, table, id));
      if (id && method === 'PATCH') return withRefresh(await updateRecord(env, u, table, id, req, now));
    }
    throw new HttpError(404, 'not_found', 'Not found.');
  } catch (e) {
    if (e instanceof HttpError) return json({ code: e.code, message: e.message }, e.status);
    if (e instanceof ValidationError) return json({ code: e.code, message: e.message }, 400);
    console.error('api error', e);
    return json({ code: 'server_error', message: 'Something went wrong on the server.' }, 500);
  }
}
