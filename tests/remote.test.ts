import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpRemote, isRowLike, classifyError } from '@/data/remote';
import { SyncEngine } from '@/data/engine';
import { MemoryStorage } from '@/data/storage';
import { handleApi, type Env } from '../server/app';
import { createTestD1 } from './helpers/d1';
import { habitDefaults, completionDefaults } from './helpers/fakeServer';

const ORIGIN = 'https://daymark.test';
const H = 'aaaaaaaa-0000-4000-8000-000000000001';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; vi.restoreAllMocks(); });

const reply = (body: string, status = 200, type = 'application/json') =>
  vi.fn(async () => new Response(body, { status, headers: { 'content-type': type } }));

describe('HTTP remote response guard', () => {
  it('recognises real rows only', () => {
    expect(isRowLike({ id: 'a', version: 1 })).toBe(true);
    expect(isRowLike([])).toBe(false);
    expect(isRowLike({})).toBe(false);
    expect(isRowLike(null)).toBe(false);
  });
  it('treats a malformed insert response as a retryable error, not as data', async () => {
    globalThis.fetch = reply('[]', 201) as typeof fetch;
    const r = await createHttpRemote().insert('habits', { id: 'x' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('transient');
  });
  it('treats a captive portal page as a retryable error', async () => {
    globalThis.fetch = reply('<html>captive portal</html>', 200, 'text/html') as typeof fetch;
    const r = await createHttpRemote().pull('habits', null, 0, 10);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('transient');
  });
  it('accepts a proper pull and sends the CSRF header', async () => {
    const f = reply(JSON.stringify({ rows: [{ id: 'a', version: 1, updated_at: '2026-01-01T00:00:00Z' }] }));
    globalThis.fetch = f as typeof fetch;
    const r = await createHttpRemote().pull('habits', '2026-01-01T00:00:00.000Z', 0, 10);
    expect(r.ok).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/data/habits?');
    expect(url).toContain('since=2026-01-01T00%3A00%3A00.000Z');
    expect((init.headers as Record<string, string>)['X-Requested-With']).toBe('daymark');
  });
  it('maps server errors to the sync engine\'s error kinds', async () => {
    globalThis.fetch = reply(JSON.stringify({ code: '23505', message: 'dup' }), 409) as typeof fetch;
    let r = await createHttpRemote().insert('habits', { id: 'x' });
    expect(!r.ok && r.error.kind).toBe('duplicate');
    globalThis.fetch = reply(JSON.stringify({ code: 'PGRST301', message: 'expired' }), 401) as typeof fetch;
    r = await createHttpRemote().insert('habits', { id: 'x' });
    expect(!r.ok && r.error.kind).toBe('auth');
    globalThis.fetch = reply(JSON.stringify({ code: '23514', message: 'bad' }), 400) as typeof fetch;
    r = await createHttpRemote().insert('habits', { id: 'x' });
    expect(!r.ok && r.error.kind).toBe('invalid');
    globalThis.fetch = reply(JSON.stringify({ code: 'server_error', message: 'oops' }), 500) as typeof fetch;
    r = await createHttpRemote().insert('habits', { id: 'x' });
    expect(!r.ok && r.error.kind).toBe('transient');
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    r = await createHttpRemote().insert('habits', { id: 'x' });
    expect(!r.ok && r.error.kind).toBe('network');
  });
  it('classifies offline errors as network', () => {
    expect(classifyError(new TypeError('Load failed')).kind).toBe('network');
  });
});

describe('end to end: two devices syncing through the real API', () => {
  let env: Env;
  let now: number;
  const cookies: Record<string, string> = {};

  beforeEach(() => {
    env = { DB: createTestD1() };
    now = Date.parse('2026-11-01T10:00:00.000Z');
    // Each device talks to /<device>/api/...; the stub strips the prefix and adds that device's cookie.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const m = /^\/(\w+)(\/api\/.*)$/.exec(String(input))!;
      const dev = m[1]!;
      const headers = new Headers(init?.headers);
      if (cookies[dev]) headers.set('cookie', cookies[dev]!);
      now += 5;
      const res = await handleApi(new Request(ORIGIN + m[2], { ...init, headers }), env, now);
      const set = res.headers.get('set-cookie');
      if (set) cookies[dev] = set.split(';')[0]!;
      return res;
    }) as typeof fetch;
  });

  async function device(name: string, userId: string) {
    const engine = new SyncEngine({
      userId, storage: new MemoryStorage(), remote: createHttpRemote(`/${name}/api/data`),
      now: () => new Date(now), schedule: () => () => {},
    });
    await engine.init();
    return engine;
  }

  async function login(dev: string, path: 'signup' | 'signin') {
    const res = await fetch(`/${dev}/api/auth/${path}`, {
      method: 'POST', headers: { 'X-Requested-With': 'daymark', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'me@example.com', password: 'correct horse' }),
    });
    expect(res.ok).toBe(true);
    return ((await res.json()) as { user: { id: string } }).user.id;
  }

  it('a habit and its check-ins made on the phone appear on the laptop, and edits flow back', async () => {
    const userId = await login('phone', 'signup');
    expect(await login('laptop', 'signin')).toBe(userId);
    const phone = await device('phone', userId);
    const laptop = await device('laptop', userId);

    phone.upsert('habits', H, { name: 'Meditate' }, habitDefaults);
    const C = 'cccccccc-0000-4000-8000-000000000001';
    phone.upsert('habit_completions', C, { habit_id: H, local_date: '2026-11-01' }, completionDefaults);
    await phone.sync();
    expect(phone.getStatus()).toMatchObject({ pending: 0, rejected: 0 });

    await laptop.sync();
    expect(laptop.get('habits', H)).toMatchObject({ name: 'Meditate', version: 1 });
    expect(laptop.rows('habit_completions')).toHaveLength(1);
    expect(laptop.rows('profiles')[0]).toMatchObject({ id: userId });

    laptop.upsert('habits', H, { name: 'Meditate 10 min' });
    await laptop.sync();
    await phone.sync();
    expect(phone.get('habits', H)).toMatchObject({ name: 'Meditate 10 min', version: 2 });
  });

  it('merges concurrent edits to different fields of the same record', async () => {
    const userId = await login('phone', 'signup');
    await login('laptop', 'signin');
    const phone = await device('phone', userId);
    const laptop = await device('laptop', userId);
    phone.upsert('habits', H, { name: 'Run' }, habitDefaults);
    await phone.sync(); await laptop.sync();

    phone.upsert('habits', H, { name: 'Run 5k' });
    laptop.upsert('habits', H, { description: 'Before breakfast' });
    await phone.sync(); await laptop.sync(); await phone.sync();
    for (const d of [phone, laptop]) expect(d.get('habits', H)).toMatchObject({ name: 'Run 5k', description: 'Before breakfast', version: 3 });
  });
});
