import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const H_A = 'aaaaaaaa-0000-4000-8000-000000000001';

let db: PGlite;

/** Run a callback as a signed-in user (role "authenticated" + JWT subject). */
async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const fails = async (p: Promise<unknown>) => { try { await p; return false; } catch { return true; } };

beforeAll(async () => {
  db = new PGlite();
  // Minimal stand-in for Supabase's auth schema and roles.
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    grant select, delete on auth.users to authenticated;
  `);
  await db.exec(readFileSync('supabase/migrations/20261022000000_init.sql', 'utf8'));
  await db.exec(`insert into auth.users values ('${A}','a@x.com','{}'), ('${B}','b@x.com','{"display_name":"Bee"}');`);
});

describe('schema + RLS', () => {
  it('creates a profile automatically on sign-up', async () => {
    const r = await db.query<{ id: string; display_name: string }>('select id, display_name from public.profiles order by display_name');
    expect(r.rows.map(x => x.display_name)).toEqual(['Bee', 'a']);
  });

  it('lets a user create and read their own habit', async () => {
    await as(A, () => db.exec(`insert into public.habits (id, name) values ('${H_A}', 'Read')`));
    const r = await as(A, () => db.query('select * from public.habits'));
    expect(r.rows).toHaveLength(1);
  });

  it('user B cannot see user A rows', async () => {
    const r = await as(B, () => db.query('select * from public.habits'));
    expect(r.rows).toHaveLength(0);
  });

  it('user B cannot update or delete user A rows (0 rows affected)', async () => {
    const u = await as(B, () => db.query(`update public.habits set name='hacked' where id='${H_A}' returning id`));
    const d = await as(B, () => db.query(`delete from public.habits where id='${H_A}' returning id`));
    expect(u.rows).toHaveLength(0);
    expect(d.rows).toHaveLength(0);
    const still = await as(A, () => db.query<{ name: string }>('select name from public.habits'));
    expect(still.rows[0]?.name).toBe('Read');
  });

  it('user B cannot insert a row owned by user A', async () => {
    expect(await as(B, () => fails(db.exec(
      `insert into public.habits (id, user_id, name) values ('aaaaaaaa-0000-4000-8000-000000000002', '${A}', 'x')`)))).toBe(true);
  });

  it('user B cannot attach a completion to user A\'s habit (composite FK)', async () => {
    expect(await as(B, () => fails(db.exec(
      `insert into public.habit_completions (id, habit_id, local_date) values (gen_random_uuid(), '${H_A}', '2026-10-22')`)))).toBe(true);
  });

  it('user cannot move a row to another user via update', async () => {
    const r = await as(A, () => db.query<{ user_id: string }>(`update public.habits set user_id='${B}' where id='${H_A}' returning user_id`));
    // either rejected or silently ignored by the trigger - ownership must not change
    const owner = await db.query<{ user_id: string }>(`select user_id from public.habits where id='${H_A}'`);
    expect(owner.rows[0]?.user_id).toBe(A);
    expect(r.rows.length === 0 || r.rows[0]?.user_id === A).toBe(true);
  });

  it('anonymous role cannot read anything', async () => {
    expect(await as(null, () => fails(db.query('select * from public.habits')))).toBe(true);
  });

  it('enforces one completion per habit per day', async () => {
    await as(A, () => db.exec(`insert into public.habit_completions (id, habit_id, local_date) values (gen_random_uuid(), '${H_A}', '2026-10-22')`));
    expect(await as(A, () => fails(db.exec(
      `insert into public.habit_completions (id, habit_id, local_date) values (gen_random_uuid(), '${H_A}', '2026-10-22')`)))).toBe(true);
  });

  it('bumps version on update and ignores client-supplied version', async () => {
    const before = await db.query<{ version: number }>(`select version from public.habits where id='${H_A}'`);
    const r = await as(A, () => db.query<{ version: number }>(`update public.habits set name='Read more', version=99 where id='${H_A}' returning version`));
    expect(r.rows[0]?.version).toBe((before.rows[0]?.version ?? 0) + 1);
  });

  it('optimistic concurrency: update with a stale version matches 0 rows', async () => {
    const r = await as(A, () => db.query(`update public.habits set name='stale' where id='${H_A}' and version=1 returning id`));
    expect(r.rows).toHaveLength(0);
  });

  it('wipes private text when a record is soft-deleted', async () => {
    const id = 'bbbbbbbb-0000-4000-8000-000000000001';
    await as(A, () => db.exec(`insert into public.journal_entries (id, local_date, title, body, mood) values ('${id}', '2026-10-22', 'Secret', 'Dear diary', 4)`));
    await as(A, () => db.exec(`update public.journal_entries set deleted_at = now() where id='${id}'`));
    const r = await db.query<{ title: string; body: string; mood: number | null }>(`select title, body, mood from public.journal_entries where id='${id}'`);
    expect(r.rows[0]).toEqual({ title: '', body: '', mood: null });
  });

  it('deleting a habit tombstones its completions', async () => {
    await as(A, () => db.exec(`update public.habits set deleted_at = now() where id='${H_A}'`));
    const r = await db.query<{ deleted_at: string | null; value: string | null }>(`select deleted_at, value from public.habit_completions where habit_id='${H_A}'`);
    expect(r.rows.every(x => x.deleted_at !== null && x.value === null)).toBe(true);
  });

  it('XP ledger is append-only and idempotent by event_key', async () => {
    const ins = (id: string) => db.exec(`insert into public.xp_events (id, event_key, kind, xp, local_date) values ('${id}', 'habit:h1:2026-10-22', 'habit', 10, '2026-10-22')`);
    await as(A, () => ins('cccccccc-0000-4000-8000-000000000001'));
    expect(await as(A, () => fails(ins('cccccccc-0000-4000-8000-000000000002')))).toBe(true); // duplicate key
    // No UPDATE/DELETE privilege exists on the ledger: both must be refused outright.
    expect(await as(A, () => fails(db.query(`update public.xp_events set xp = 100`)))).toBe(true);
    expect(await as(A, () => fails(db.query(`delete from public.xp_events`)))).toBe(true);
    const total = await db.query<{ xp: number }>(`select xp from public.xp_events`);
    expect(total.rows.map(r => r.xp)).toEqual([10]);
  });

  it('validates input with constraints', async () => {
    expect(await as(A, () => fails(db.exec(`insert into public.habits (id, name, frequency_type) values (gen_random_uuid(), 'x', 'weekdays')`)))).toBe(true);
    expect(await as(A, () => fails(db.exec(`insert into public.habits (id, name) values (gen_random_uuid(), '')`)))).toBe(true);
    expect(await as(A, () => fails(db.exec(`insert into public.plans (id, title, plan_date, all_day, start_time) values (gen_random_uuid(), 't', '2026-10-22', true, '10:00')`)))).toBe(true);
  });

  it('delete_my_account removes the user and cascades all their data', async () => {
    await as(B, () => db.exec(`insert into public.plans (id, title, plan_date) values (gen_random_uuid(), 'Mine', '2026-10-25')`));
    await as(B, () => db.exec(`select public.delete_my_account()`));
    expect((await db.query(`select 1 from auth.users where id='${B}'`)).rows).toHaveLength(0);
    expect((await db.query(`select 1 from public.plans where user_id='${B}'`)).rows).toHaveLength(0);
    expect((await db.query(`select 1 from public.profiles where id='${B}'`)).rows).toHaveLength(0);
    // A is untouched
    expect((await db.query(`select 1 from public.profiles where id='${A}'`)).rows).toHaveLength(1);
  });

  it('delete_my_account refuses anonymous callers', async () => {
    expect(await as(null, () => fails(db.exec(`select public.delete_my_account()`)))).toBe(true);
  });
});
