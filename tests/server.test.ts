import { beforeEach, describe, expect, it } from 'vitest';
import { handleApi, type Env } from '../server/app';
import { TABLES as SERVER_TABLES } from '../server/tables';
import { TABLE_CONFIG } from '@/data/schema';
import { TABLES } from '@/types/db';
import { createTestD1 } from './helpers/d1';

const ORIGIN = 'https://daymark.test';
const H1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const C1 = 'cccccccc-0000-4000-8000-000000000001';
const C2 = 'cccccccc-0000-4000-8000-000000000002';

let env: Env & { DB: ReturnType<typeof createTestD1> };
let now = Date.parse('2026-11-01T10:00:00.000Z');

interface Res { status: number; body: any; cookie: string | null }

async function call(method: string, path: string, opts: { body?: unknown; cookie?: string | null; headers?: Record<string, string>; ip?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = { 'x-requested-with': 'daymark', 'cf-connecting-ip': opts.ip ?? '1.2.3.4', ...opts.headers };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.cookie) headers.cookie = opts.cookie;
  const res = await handleApi(new Request(ORIGIN + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined }), env, now);
  const set = res.headers.get('set-cookie');
  return { status: res.status, body: await res.json(), cookie: set ? set.split(';')[0]! : null };
}

async function signUp(email = 'me@example.com', password = 'correct horse') {
  const r = await call('POST', '/api/auth/signup', { body: { email, password, displayName: 'Me' } });
  expect(r.status).toBe(201);
  return { id: r.body.user.id as string, cookie: r.cookie! };
}

const habit = (extra: Record<string, unknown> = {}) => ({ id: H1, name: 'Read', start_date: '2026-11-01', ...extra });

beforeEach(() => {
  env = { DB: createTestD1() };
  now = Date.parse('2026-11-01T10:00:00.000Z');
});

describe('accounts', () => {
  it('signs up, keeps a session cookie, and creates the profile', async () => {
    const { id, cookie } = await signUp('Me@Example.com ');
    expect(cookie).toMatch(/^__Host-daymark_session=.{40,}$/);
    const s = await call('GET', '/api/auth/session', { cookie });
    expect(s.body.user).toEqual({ id, email: 'me@example.com' });
    const p = await call('GET', `/api/data/profiles/${id}`, { cookie });
    expect(p.body.row).toMatchObject({ id, display_name: 'Me', version: 1 });
    expect(p.body.row.user_id).toBeUndefined();
  });

  it('stores only hashes of passwords and session tokens', async () => {
    const { cookie } = await signUp();
    const u = env.DB.raw.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
    expect(u.password_hash).toMatch(/^pbkdf2-sha256\$/);
    expect(u.password_hash).not.toContain('correct horse');
    const s = env.DB.raw.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    expect(cookie).not.toContain(s.token_hash);
  });

  it('rejects duplicate emails, bad emails and weak passwords', async () => {
    await signUp();
    expect((await call('POST', '/api/auth/signup', { body: { email: 'ME@example.com', password: 'another one' } })).status).toBe(409);
    expect((await call('POST', '/api/auth/signup', { body: { email: 'nope', password: 'long enough' } })).body.code).toBe('invalid_email');
    expect((await call('POST', '/api/auth/signup', { body: { email: 'a@b.co', password: 'short' } })).body.code).toBe('weak_password');
  });

  it('signs in with the right password only, and signs out', async () => {
    await signUp();
    const bad = await call('POST', '/api/auth/signin', { body: { email: 'me@example.com', password: 'wrong password' } });
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe('invalid_credentials');
    const unknown = await call('POST', '/api/auth/signin', { body: { email: 'who@example.com', password: 'whatever1' } });
    expect(unknown.body.message).toBe(bad.body.message);
    const ok = await call('POST', '/api/auth/signin', { body: { email: 'ME@example.com', password: 'correct horse' } });
    expect(ok.status).toBe(200);
    expect((await call('GET', '/api/auth/session', { cookie: ok.cookie })).status).toBe(200);
    await call('POST', '/api/auth/signout', { body: {}, cookie: ok.cookie });
    expect((await call('GET', '/api/auth/session', { cookie: ok.cookie })).status).toBe(401);
  });

  it('throttles repeated wrong passwords', async () => {
    await signUp();
    for (let i = 0; i < 10; i++) await call('POST', '/api/auth/signin', { body: { email: 'me@example.com', password: 'wrong password' } });
    const r = await call('POST', '/api/auth/signin', { body: { email: 'me@example.com', password: 'correct horse' } });
    expect(r.status).toBe(429);
    now += 16 * 60_000;
    expect((await call('POST', '/api/auth/signin', { body: { email: 'me@example.com', password: 'correct horse' } })).status).toBe(200);
  });

  it('honours ALLOWED_EMAILS', async () => {
    env.ALLOWED_EMAILS = 'me@example.com, other@example.com';
    expect((await call('POST', '/api/auth/signup', { body: { email: 'stranger@example.com', password: 'long enough' } })).status).toBe(403);
    await signUp();
  });

  it('expires sessions, and slides the expiry for active users', async () => {
    const { cookie } = await signUp();
    now += 2 * 86_400_000;
    const r = await call('GET', '/api/auth/session', { cookie });
    expect(r.status).toBe(200);
    expect(r.cookie).toBe(cookie);       // refreshed
    now += 89 * 86_400_000;
    expect((await call('GET', '/api/auth/session', { cookie })).status).toBe(200);
    now += 91 * 86_400_000;
    expect((await call('GET', '/api/auth/session', { cookie })).status).toBe(401);
  });

  it('changes the password (needs the current one) and signs out other devices', async () => {
    const a = await signUp();
    const b = await call('POST', '/api/auth/signin', { body: { email: 'me@example.com', password: 'correct horse' } });
    expect((await call('POST', '/api/auth/password', { cookie: a.cookie, body: { currentPassword: 'nope nope', newPassword: 'brand new pw' } })).status).toBe(403);
    expect((await call('POST', '/api/auth/password', { cookie: a.cookie, body: { currentPassword: 'correct horse', newPassword: 'brand new pw' } })).status).toBe(200);
    expect((await call('GET', '/api/auth/session', { cookie: a.cookie })).status).toBe(200);
    expect((await call('GET', '/api/auth/session', { cookie: b.cookie })).status).toBe(401);
    expect((await call('POST', '/api/auth/signin', { body: { email: 'me@example.com', password: 'brand new pw' } })).status).toBe(200);
  });

  it('deletes the account and all its data', async () => {
    const a = await signUp();
    await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit() });
    expect((await call('POST', '/api/auth/delete-account', { cookie: a.cookie, body: { password: 'wrong one!' } })).status).toBe(403);
    expect((await call('POST', '/api/auth/delete-account', { cookie: a.cookie, body: { password: 'correct horse' } })).status).toBe(200);
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM records').get()).toEqual({ n: 0 });
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 });
    expect((await call('GET', '/api/auth/session', { cookie: a.cookie })).status).toBe(401);
  });
});

describe('request safety', () => {
  it('requires the CSRF header and JSON bodies', async () => {
    const a = await signUp();
    expect((await call('GET', '/api/auth/session', { cookie: a.cookie, headers: { 'x-requested-with': '' } })).status).toBe(403);
    const res = await handleApi(new Request(ORIGIN + '/api/data/habits', { method: 'POST', headers: { 'x-requested-with': 'daymark', 'content-type': 'text/plain', cookie: a.cookie }, body: '{}' }), env, now);
    expect(res.status).toBe(415);
  });

  it('requires a session for data', async () => {
    const r = await call('GET', '/api/data/habits');
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('PGRST301');
  });

  it('never lets one user see or change another user\'s records', async () => {
    const a = await signUp('a@example.com');
    const b = await signUp('b@example.com');
    await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit() });
    expect((await call('GET', '/api/data/habits', { cookie: b.cookie })).body.rows).toEqual([]);
    expect((await call('GET', `/api/data/habits/${H1}`, { cookie: b.cookie })).body.row).toBeNull();
    expect((await call('PATCH', `/api/data/habits/${H1}`, { cookie: b.cookie, body: { patch: { name: 'Hacked' }, baseVersion: 1 } })).body.row).toBeNull();
    expect((await call('POST', '/api/data/habits', { cookie: b.cookie, body: habit() })).status).toBe(409);   // same id: refused, not overwritten
    expect((await call('GET', `/api/data/profiles/${a.id}`, { cookie: b.cookie })).body.row).toBeNull();
    expect((await call('POST', '/api/data/habits', { cookie: b.cookie, body: { ...habit({ id: 'aaaaaaaa-0000-4000-8000-000000000002' }), user_id: a.id } })).status).toBe(403);
    expect((await call('GET', `/api/data/habits/${H1}`, { cookie: a.cookie })).body.row.name).toBe('Read');
  });
});

describe('sync endpoints', () => {
  it('inserts with defaults, bumps versions, and refuses stale updates', async () => {
    const a = await signUp();
    const ins = await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit({ version: 99, user_id: a.id }) });
    expect(ins.status).toBe(201);
    expect(ins.body).toMatchObject({ id: H1, user_id: a.id, version: 1, category: 'custom', weekdays: [], deleted_at: null });
    now += 1000;
    const up = await call('PATCH', `/api/data/habits/${H1}`, { cookie: a.cookie, body: { patch: { name: 'Read more', version: 50 }, baseVersion: 1 } });
    expect(up.body.row).toMatchObject({ name: 'Read more', version: 2 });
    expect(up.body.row.updated_at > ins.body.updated_at).toBe(true);
    const stale = await call('PATCH', `/api/data/habits/${H1}`, { cookie: a.cookie, body: { patch: { name: 'Old' }, baseVersion: 1 } });
    expect(stale.body.row).toBeNull();
  });

  it('validates like the old database constraints did', async () => {
    const a = await signUp();
    const r1 = await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit({ name: '' }) });
    expect(r1.status).toBe(400); expect(r1.body.code).toBe('23514');
    expect((await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit({ hacker: 1 }) })).body.code).toBe('PGRST204');
    expect((await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit({ frequency_type: 'weekdays' }) })).body.code).toBe('23514');
    expect((await call('POST', '/api/data/habits', { cookie: a.cookie, body: { ...habit(), id: 'not-a-uuid' } })).body.code).toBe('22P02');
    expect((await call('POST', '/api/data/habit_completions', { cookie: a.cookie, body: { id: C1, habit_id: H1, local_date: '2026-11-01' } })).body.code).toBe('23503');
  });

  it('enforces natural keys, so two offline devices cannot create duplicates', async () => {
    const a = await signUp();
    await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit() });
    expect((await call('POST', '/api/data/habit_completions', { cookie: a.cookie, body: { id: C1, habit_id: H1, local_date: '2026-11-01' } })).status).toBe(201);
    const dup = await call('POST', '/api/data/habit_completions', { cookie: a.cookie, body: { id: C2, habit_id: H1, local_date: '2026-11-01' } });
    expect(dup.status).toBe(409); expect(dup.body.code).toBe('23505');
    // a different user may use the same natural key
    const b = await signUp('b@example.com');
    const G = 'bbbbbbbb-0000-4000-8000-000000000001';
    await call('POST', '/api/data/gratitude_entries', { cookie: a.cookie, body: { id: 'bbbbbbbb-0000-4000-8000-000000000002', local_date: '2026-11-01' } });
    expect((await call('POST', '/api/data/gratitude_entries', { cookie: b.cookie, body: { id: G, local_date: '2026-11-01' } })).status).toBe(201);
  });

  it('wipes private text on delete and tombstones a deleted habit\'s history', async () => {
    const a = await signUp();
    await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit({ description: 'secret' }) });
    await call('POST', '/api/data/habit_completions', { cookie: a.cookie, body: { id: C1, habit_id: H1, local_date: '2026-11-01', note: 'private' } });
    now += 1000;
    const del = await call('PATCH', `/api/data/habits/${H1}`, { cookie: a.cookie, body: { patch: { deleted_at: new Date(now).toISOString() }, baseVersion: 1 } });
    expect(del.body.row).toMatchObject({ name: 'deleted', description: null, version: 2 });
    const c = (await call('GET', `/api/data/habit_completions/${C1}`, { cookie: a.cookie })).body.row;
    expect(c).toMatchObject({ note: null, version: 2 });
    expect(c.deleted_at).not.toBeNull();
  });

  it('keeps append-only tables append-only', async () => {
    const a = await signUp();
    const X = 'dddddddd-0000-4000-8000-000000000001';
    await call('POST', '/api/data/xp_events', { cookie: a.cookie, body: { id: X, event_key: 'habit:1', kind: 'habit', xp: 10, local_date: '2026-11-01' } });
    const r = await call('PATCH', `/api/data/xp_events/${X}`, { cookie: a.cookie, body: { patch: { xp: 100 }, baseVersion: 1 } });
    expect(r.status).toBe(403);
  });

  it('pulls changes since a time, oldest first, in pages', async () => {
    const a = await signUp();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = `aaaaaaaa-0000-4000-8000-00000000001${i}`; ids.push(id);
      now += 1000;
      await call('POST', '/api/data/habits', { cookie: a.cookie, body: habit({ id, name: `H${i}` }) });
    }
    const all = (await call('GET', '/api/data/habits?offset=0&limit=3', { cookie: a.cookie })).body.rows;
    expect(all.map((r: any) => r.name)).toEqual(['H0', 'H1', 'H2']);
    const next = (await call('GET', '/api/data/habits?offset=3&limit=3', { cookie: a.cookie })).body.rows;
    expect(next.map((r: any) => r.name)).toEqual(['H3', 'H4']);
    const since = all[2].updated_at;
    const recent = (await call('GET', `/api/data/habits?since=${encodeURIComponent(since)}`, { cookie: a.cookie })).body.rows;
    expect(recent.map((r: any) => r.name)).toEqual(['H2', 'H3', 'H4']);
  });
});

describe('server rules stay in step with the client table config', () => {
  it('covers every synced table with matching append-only and wipe rules', () => {
    for (const t of TABLES) {
      const s = SERVER_TABLES[t];
      expect(s, t).toBeDefined();
      expect(s.appendOnly, t).toBe(TABLE_CONFIG[t].appendOnly);
      expect(s.hasUserId, t).toBe(TABLE_CONFIG[t].hasUserId);
      expect(s.wipe, t).toEqual(TABLE_CONFIG[t].wipe);
      for (const col of Object.keys(s.wipe)) expect(s.cols[col], `${t}.${col}`).toBeDefined();
    }
  });
});
