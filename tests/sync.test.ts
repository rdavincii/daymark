import { describe, it, expect } from 'vitest';
import {
  FakeServer, makeDevice, USER, habitDefaults, completionDefaults, gratitudeDefaults, planDefaults, journalDefaults,
} from './helpers/fakeServer';
import { stableId, uuid } from '@/lib/uuid';
import { MemoryStorage } from '@/data/storage';
import type { Habit, Plan, JournalEntry, GratitudeEntry } from '@/types/db';

const H = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('local-first writes', () => {
  it('shows a change immediately and queues it, without touching the network', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, { name: 'Read' }, habitDefaults);
    expect(d.engine.rows('habits')).toHaveLength(1);
    expect(d.engine.getStatus()).toMatchObject({ pending: 1, state: 'syncing' });
    expect(s.calls).toHaveLength(0);
  });

  it('does not mark data as synced until the server confirms', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    expect(d.engine.getStatus().state).not.toBe('synced');
    await d.engine.sync();
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0 });
    expect(s.row('habits', H)).toMatchObject({ name: 'Read', version: 1, user_id: USER });
    expect(d.engine.get('habits', H)).toMatchObject({ version: 1 });
  });

  it('coalesces many quick edits into one request', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, { name: 'A' }, habitDefaults);
    for (const n of ['B', 'C', 'D', 'E']) d.engine.upsert('habits', H, { name: n });
    await d.engine.sync();
    expect(s.calls.filter(c => c.method === 'insert')).toHaveLength(1);
    expect(s.row('habits', H)!.name).toBe('E');
  });

  it('ignores a no-op edit', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    await d.engine.sync();
    d.engine.upsert('habits', H, { name: 'Read' });
    expect(d.engine.getStatus().pending).toBe(0);
  });

  it('refuses to create a record without defaults', async () => {
    const d = await makeDevice(new FakeServer());
    expect(() => d.engine.upsert('habits', H, { name: 'x' })).toThrow();
  });
});

describe('offline', () => {
  it('queues while offline, reports Offline, and syncs when back online', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    s.online = false;
    d.engine.upsert('habits', H, {}, habitDefaults);
    await d.engine.sync();
    expect(d.engine.getStatus()).toMatchObject({ state: 'offline', pending: 1 });
    expect(s.count('habits')).toBe(0);
    expect(d.engine.rows('habits')).toHaveLength(1);        // still usable offline

    s.online = true;
    d.engine.setBrowserOnline(true);
    await d.engine.sync();
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0 });
    expect(s.count('habits')).toBe(1);
  });

  it('keeps pending changes across an app restart (closed the browser while offline)', async () => {
    const s = new FakeServer();
    const storage = new MemoryStorage();
    const d1 = await makeDevice(s, { storage });
    s.online = false;
    d1.engine.upsert('habits', H, {}, habitDefaults);
    d1.engine.upsert('journal_entries', 'bbbbbbbb-0000-4000-8000-000000000001', { body: 'Dear diary' }, journalDefaults);
    await d1.engine.flushLocal();
    await d1.engine.sync();
    d1.engine.destroy();

    s.online = true;
    const d2 = await makeDevice(s, { storage });            // "reopen the app"
    expect(d2.engine.rows('habits')).toHaveLength(1);
    expect(d2.engine.rows('journal_entries')[0]).toMatchObject({ body: 'Dear diary' });
    expect(d2.engine.getStatus().pending).toBe(2);
    await d2.engine.sync();
    expect(d2.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0 });
    expect(s.count('habits')).toBe(1);
    expect(s.count('journal_entries')).toBe(1);
  });

  it('retries with backoff after a server error and then succeeds', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    s.failNext = [{ kind: 'transient', message: '503' }, { kind: 'transient', message: '503' }];
    await d.engine.sync();
    expect(d.engine.getStatus()).toMatchObject({ state: 'failed', pending: 1 });
    expect(d.timers.some(t => !t.cancelled && t.ms >= 2000)).toBe(true);   // retry scheduled
    await d.runTimers();                                                    // second failure
    expect(d.engine.getStatus().state).toBe('failed');
    await d.runTimers();                                                    // succeeds
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0 });
    expect(s.count('habits')).toBe(1);
  });

  it('a lost response to an insert does not create a duplicate on retry', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    s.loseNextResponse = true;                       // server saved it, client never heard back
    await d.engine.sync();
    expect(d.engine.getStatus().state).toBe('offline');
    expect(s.count('habits')).toBe(1);
    d.engine.setBrowserOnline(true);
    await d.engine.sync();                           // retry hits "already exists" and adopts the server copy
    expect(s.count('habits')).toBe(1);
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0, conflicts: 0 });
    expect(d.engine.get('habits', H)!.version).toBe(1);
  });

  it('a lost response to an update does not apply it twice or conflict with itself', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    await d.engine.sync();
    d.engine.upsert('habits', H, { name: 'Read daily' });
    s.loseNextResponse = true;
    await d.engine.sync();
    d.engine.setBrowserOnline(true);
    await d.engine.sync();
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0, conflicts: 0 });
    expect(s.row('habits', H)).toMatchObject({ name: 'Read daily', version: 2 });
  });
});

describe('two devices, one account', () => {
  it('a record created on A appears on B after B syncs', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    A.engine.upsert('habits', H, { name: 'Meditate' }, habitDefaults);
    await A.engine.sync();
    expect(B.engine.rows('habits')).toHaveLength(0);
    await B.engine.sync();
    expect(B.engine.rows('habits')[0]).toMatchObject({ name: 'Meditate' });
  });

  it('a later edit propagates and bumps version everywhere', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    A.engine.upsert('habits', H, {}, habitDefaults); await A.engine.sync(); await B.engine.sync();
    B.engine.upsert('habits', H, { name: 'Read 20 pages' }); await B.engine.sync();
    await A.engine.sync();
    expect(A.engine.get('habits', H)).toMatchObject({ name: 'Read 20 pages', version: 2 });
  });

  it('the same habit ticked on both devices while offline produces ONE completion (no duplicate)', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    A.engine.upsert('habits', H, {}, habitDefaults); await A.engine.sync(); await B.engine.sync();
    s.online = false;
    const cid = stableId(USER, 'completion', H, '2026-10-22');
    A.engine.upsert('habit_completions', cid, { habit_id: H, local_date: '2026-10-22' }, completionDefaults);
    B.engine.upsert('habit_completions', cid, { habit_id: H, local_date: '2026-10-22' }, completionDefaults);
    await A.engine.sync(); await B.engine.sync();
    s.online = true;
    await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
    expect(s.count('habit_completions')).toBe(1);
    expect(A.engine.getStatus().conflicts + B.engine.getStatus().conflicts).toBe(0);
    expect(A.engine.rows('habit_completions')).toHaveLength(1);
    expect(B.engine.rows('habit_completions')).toHaveLength(1);
  });

  it('edits to DIFFERENT fields of the same record from two devices are both kept', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const P = 'cccccccc-0000-4000-8000-000000000001';
    A.engine.upsert('plans', P, { title: 'Report' }, planDefaults); await A.engine.sync(); await B.engine.sync();
    s.online = false;
    A.engine.upsert('plans', P, { notes: 'include Q3 numbers' });
    B.engine.upsert('plans', P, { priority: 3 });
    await A.engine.sync(); await B.engine.sync();
    s.online = true;
    await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
    expect(s.row('plans', P)).toMatchObject({ notes: 'include Q3 numbers', priority: 3, title: 'Report' });
    expect(A.engine.get('plans', P)).toMatchObject({ notes: 'include Q3 numbers', priority: 3 });
    expect(A.engine.getStatus().conflicts + B.engine.getStatus().conflicts).toBe(0);
  });

  it('the same field edited differently on two devices is a conflict: nothing is lost, the user decides', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const J = 'bbbbbbbb-0000-4000-8000-000000000002';
    A.engine.upsert('journal_entries', J, { body: 'Start' }, journalDefaults); await A.engine.sync(); await B.engine.sync();
    s.online = false;
    A.engine.upsert('journal_entries', J, { body: 'Start. Written on the phone.' });
    B.engine.upsert('journal_entries', J, { body: 'Start. Written on the laptop.' });
    await A.engine.sync(); await B.engine.sync();
    s.online = true;
    await A.engine.sync();                     // A reaches the server first
    await B.engine.sync();                     // B's edit now conflicts
    expect(s.row('journal_entries', J)!.body).toBe('Start. Written on the phone.');   // server value kept
    const conflicts = B.engine.getConflicts();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ field: 'body', local: 'Start. Written on the laptop.', remote: 'Start. Written on the phone.' });
    expect(B.engine.get('journal_entries', J)!.body).toBe('Start. Written on the phone.');
    expect(B.engine.getStatus().pending).toBe(0);

    // user chooses "keep mine"
    B.engine.resolveConflict(conflicts[0]!.id, 'mine');
    await B.engine.sync(); await A.engine.sync();
    expect(s.row('journal_entries', J)!.body).toBe('Start. Written on the laptop.');
    expect(A.engine.get('journal_entries', J)!.body).toBe('Start. Written on the laptop.');
    expect(B.engine.getStatus().conflicts).toBe(0);
  });

  it('"keep theirs" simply dismisses the conflict', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const J = 'bbbbbbbb-0000-4000-8000-000000000003';
    A.engine.upsert('journal_entries', J, { title: 't' }, journalDefaults); await A.engine.sync(); await B.engine.sync();
    s.online = false;
    A.engine.upsert('journal_entries', J, { title: 'A' }); B.engine.upsert('journal_entries', J, { title: 'B' });
    await A.engine.sync(); await B.engine.sync(); s.online = true;
    await A.engine.sync(); await B.engine.sync();
    B.engine.resolveConflict(B.engine.getConflicts()[0]!.id, 'theirs');
    await B.engine.sync();
    expect(s.row('journal_entries', J)!.title).toBe('A');
    expect(B.engine.getStatus()).toMatchObject({ conflicts: 0, pending: 0 });
  });

  it('gratitude written on both devices for the same day while offline surfaces a conflict instead of overwriting', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const G = stableId(USER, 'gratitude', '2026-10-22');
    s.online = false;
    A.engine.upsert('gratitude_entries', G, { local_date: '2026-10-22', grateful_1: 'Coffee' }, gratitudeDefaults);
    B.engine.upsert('gratitude_entries', G, { local_date: '2026-10-22', grateful_1: 'Sunshine', grateful_2: 'Family' }, gratitudeDefaults);
    await A.engine.sync(); await B.engine.sync(); s.online = true;
    await A.engine.sync(); await B.engine.sync();
    expect(s.count('gratitude_entries')).toBe(1);
    const row = s.row('gratitude_entries', G)!;
    expect(row.grateful_1).toBe('Coffee');
    expect(row.grateful_2).toBe('Family');                    // non-conflicting field merged in
    expect(B.engine.getConflicts().map(c => c.field)).toEqual(['grateful_1']);
    expect(B.engine.getConflicts()[0]!.local).toBe('Sunshine');
  });

  it('XP awarded on both devices for the same event is stored once', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const id = stableId(USER, 'xp', `habit:${H}:2026-10-22`);
    const xp = { event_key: `habit:${H}:2026-10-22`, kind: 'habit', xp: 10, local_date: '2026-10-22' };
    s.online = false;
    A.engine.upsert('xp_events', id, {}, xp); B.engine.upsert('xp_events', id, {}, xp);
    await A.engine.sync(); await B.engine.sync(); s.online = true;
    await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
    expect(s.count('xp_events')).toBe(1);
    expect(A.engine.getStatus().conflicts + B.engine.getStatus().conflicts).toBe(0);
  });

  it('ledger records cannot be edited or deleted through the engine', async () => {
    const d = await makeDevice(new FakeServer());
    const id = uuid();
    d.engine.upsert('xp_events', id, {}, { event_key: 'k', kind: 'habit', xp: 10, local_date: '2026-10-22' });
    d.engine.upsert('xp_events', id, { xp: 99 });
    expect(d.engine.get('xp_events', id)!.xp).toBe(10);
    expect(() => d.engine.remove('xp_events', id)).toThrow();
  });
});

describe('deleting', () => {
  it('propagates as a tombstone and the server wipes the private text', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const J = 'bbbbbbbb-0000-4000-8000-000000000004';
    A.engine.upsert('journal_entries', J, { title: 'Secret', body: 'Very private', mood: 3 }, journalDefaults);
    await A.engine.sync(); await B.engine.sync();
    expect(B.engine.rows('journal_entries')).toHaveLength(1);

    A.engine.remove('journal_entries', J);
    expect(A.engine.rows('journal_entries')).toHaveLength(0);
    expect(A.engine.get('journal_entries', J)).toMatchObject({ title: '', body: '', mood: null });   // wiped locally at once
    await A.engine.sync(); await B.engine.sync();
    expect(B.engine.rows('journal_entries')).toHaveLength(0);
    expect(s.row('journal_entries', J)).toMatchObject({ title: '', body: '', mood: null });
    expect(s.row('journal_entries', J)!.deleted_at).toBeTruthy();
  });

  it('a record created and deleted before it ever synced never leaks content', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    const J = 'bbbbbbbb-0000-4000-8000-000000000005';
    d.engine.upsert('journal_entries', J, { body: 'oops, private' }, journalDefaults);
    d.engine.remove('journal_entries', J);
    await d.engine.sync();
    expect(JSON.stringify(s.all('journal_entries'))).not.toContain('oops');
  });

  it('a delete wins over a concurrent edit on another device', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const P = 'cccccccc-0000-4000-8000-000000000002';
    A.engine.upsert('plans', P, { title: 'Dentist' }, planDefaults); await A.engine.sync(); await B.engine.sync();
    s.online = false;
    A.engine.remove('plans', P);
    B.engine.upsert('plans', P, { title: 'Dentist at 3pm' });
    await A.engine.sync(); await B.engine.sync(); s.online = true;
    await B.engine.sync(); await A.engine.sync(); await B.engine.sync();
    expect(s.row('plans', P)!.deleted_at).toBeTruthy();
    expect(A.engine.rows('plans')).toHaveLength(0);
    expect(B.engine.rows('plans')).toHaveLength(0);
  });

  it('an edit to a record that was deleted elsewhere keeps the user\'s text as a conflict', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    const J = 'bbbbbbbb-0000-4000-8000-000000000006';
    A.engine.upsert('journal_entries', J, { body: 'original' }, journalDefaults); await A.engine.sync(); await B.engine.sync();
    s.online = false;
    A.engine.remove('journal_entries', J);
    B.engine.upsert('journal_entries', J, { body: 'original, plus a new paragraph I wrote' });
    await A.engine.sync(); await B.engine.sync(); s.online = true;
    await A.engine.sync(); await B.engine.sync();
    expect(B.engine.getConflicts().some(c => c.field === 'body' && String(c.local).includes('new paragraph'))).toBe(true);
  });

  it('re-ticking a habit after un-ticking it restores the same completion', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    const cid = stableId(USER, 'completion', H, '2026-10-22');
    d.engine.upsert('habit_completions', cid, { habit_id: H, local_date: '2026-10-22' }, completionDefaults);
    await d.engine.sync();
    d.engine.remove('habit_completions', cid);              // undo
    await d.engine.sync();
    expect(d.engine.rows('habit_completions')).toHaveLength(0);
    d.engine.upsert('habit_completions', cid, { status: 'done', deleted_at: null });     // tick again
    await d.engine.sync();
    expect(d.engine.rows('habit_completions')).toHaveLength(1);
    expect(s.count('habit_completions')).toBe(1);
    expect(s.row('habit_completions', cid)!.deleted_at).toBeNull();
  });

  it('a brand-new completion created over an existing tombstone on another device restores it', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    A.engine.upsert('habits', H, {}, habitDefaults);
    const cid = stableId(USER, 'completion', H, '2026-10-22');
    A.engine.upsert('habit_completions', cid, { habit_id: H, local_date: '2026-10-22' }, completionDefaults);
    await A.engine.sync(); await B.engine.sync();
    s.online = false;
    A.engine.remove('habit_completions', cid);
    await A.engine.sync();
    // B never saw the row (we simulate by starting a new device after the fact)
    const C = await makeDevice(s);
    s.online = true;
    await A.engine.sync();
    s.online = false;
    C.engine.upsert('habit_completions', cid, { habit_id: H, local_date: '2026-10-22', value: 5 }, completionDefaults);
    s.online = true;
    await C.engine.sync();
    expect(s.row('habit_completions', cid)).toMatchObject({ deleted_at: null, value: 5 });
  });
});

describe('edits during a sync', () => {
  it('an edit made while the previous change is being sent is not lost', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('journal_entries', 'bbbbbbbb-0000-4000-8000-000000000007', { body: 'first' }, journalDefaults);
    // Slow the network so we can edit mid-flight.
    const real = s.remoteFor(USER);
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    (d.engine as unknown as { remote: typeof real }).remote = { ...real, insert: async (t, r) => { const res = await real.insert(t, r); await gate; return res; } };
    const syncing = d.engine.sync();
    await new Promise(r => setTimeout(r, 5));
    d.engine.upsert('journal_entries', 'bbbbbbbb-0000-4000-8000-000000000007', { body: 'first, then more typed during sync' });
    release();
    await syncing;
    await d.engine.sync();
    expect(s.row('journal_entries', 'bbbbbbbb-0000-4000-8000-000000000007')!.body).toBe('first, then more typed during sync');
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', pending: 0 });
    expect((d.engine.rows('journal_entries')[0] as JournalEntry).body).toBe('first, then more typed during sync');
  });
});

describe('pulling', () => {
  it('does not overwrite a record that has unsynced local edits', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    A.engine.upsert('habits', H, {}, habitDefaults); await A.engine.sync(); await B.engine.sync();
    A.engine.upsert('habits', H, { description: 'from A' }); await A.engine.sync();
    s.online = false;
    B.engine.upsert('habits', H, { name: 'B rename' });
    s.online = true;
    // B pulls only (its push is held by a failing remote call order) - emulate with a direct pull while pending
    await B.engine.sync();
    expect(B.engine.get('habits', H)).toMatchObject({ name: 'B rename', description: 'from A' });  // merged, not clobbered
  });

  it('pages through large tables', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s);
    for (let i = 0; i < 25; i++) A.engine.upsert('plans', uuid(), { title: `Plan ${i}` }, planDefaults);
    await A.engine.sync();
    const B = await makeDevice(s, { pageSize: 10 });
    await B.engine.sync();
    expect(B.engine.rows('plans')).toHaveLength(25);
  });

  it('is incremental: a second sync only re-reads recent changes but still sees new ones', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s), B = await makeDevice(s);
    A.engine.upsert('plans', 'cccccccc-0000-4000-8000-000000000010', { title: 'One' }, planDefaults); await A.engine.sync(); await B.engine.sync();
    A.engine.upsert('plans', 'cccccccc-0000-4000-8000-000000000011', { title: 'Two' }, planDefaults); await A.engine.sync(); await B.engine.sync();
    expect(B.engine.rows('plans').map(p => (p as Plan).title).sort()).toEqual(['One', 'Two']);
  });

  it('picks up a row that committed slightly "in the past" (out-of-order commit tolerance)', async () => {
    const s = new FakeServer();
    const B = await makeDevice(s);
    s.base += 1000;
    await B.engine.sync();                                   // cursor set from an empty table (null) - then a row appears with an OLDER stamp
    const A = await makeDevice(s);
    A.engine.upsert('plans', 'cccccccc-0000-4000-8000-000000000012', { title: 'Late' }, planDefaults); await A.engine.sync();
    s.row('plans', 'cccccccc-0000-4000-8000-000000000012')!.updated_at = new Date(s.base - 60_000).toISOString();   // stamped a minute earlier
    await B.engine.sync();
    expect(B.engine.rows('plans')).toHaveLength(1);
  });

  it('never replaces a newer local copy with an older server copy', async () => {
    const s = new FakeServer();
    const A = await makeDevice(s);
    A.engine.upsert('habits', H, {}, habitDefaults); await A.engine.sync();
    A.engine.upsert('habits', H, { name: 'v2' }); await A.engine.sync();
    const stale = { ...s.row('habits', H)!, name: 'stale', version: 1 };
    s.tables.get('habits')!.set(H, stale);
    await A.engine.sync();
    expect(A.engine.get('habits', H)!.name).toBe('v2');
  });
});

describe('failures the user must hear about', () => {
  it('a change the server rejects is flagged without blocking other changes', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('plans', 'cccccccc-0000-4000-8000-000000000020', { title: 'x'.repeat(300) }, planDefaults);   // too long
    d.engine.upsert('plans', 'cccccccc-0000-4000-8000-000000000021', { title: 'Fine' }, planDefaults);
    await d.engine.sync();
    expect(s.count('plans')).toBe(1);
    expect(d.engine.getStatus()).toMatchObject({ state: 'failed', rejected: 1, pending: 0 });
    expect(d.engine.getRejected()).toHaveLength(1);
    // the user's text is still visible locally (not silently dropped)
    expect(d.engine.get('plans', 'cccccccc-0000-4000-8000-000000000020')!.title).toHaveLength(300);
  });

  it('editing a rejected record fixes it and retries', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    const P = 'cccccccc-0000-4000-8000-000000000022';
    d.engine.upsert('plans', P, { title: 'y'.repeat(300) }, planDefaults);
    await d.engine.sync();
    d.engine.upsert('plans', P, { title: 'Short now' });
    await d.engine.sync();
    expect(s.row('plans', P)!.title).toBe('Short now');
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', rejected: 0 });
  });

  it('discarding a rejected new record removes it; discarding a rejected edit restores the server copy', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    const P = 'cccccccc-0000-4000-8000-000000000023';
    d.engine.upsert('plans', P, { title: 'ok' }, planDefaults); await d.engine.sync();
    d.engine.upsert('plans', P, { title: 'z'.repeat(300) }); await d.engine.sync();
    d.engine.discardRejected(`plans:${P}`);
    expect(d.engine.get('plans', P)!.title).toBe('ok');
    const N = 'cccccccc-0000-4000-8000-000000000024';
    d.engine.upsert('plans', N, { title: 'n'.repeat(300) }, planDefaults); await d.engine.sync();
    d.engine.discardRejected(`plans:${N}`);
    expect(d.engine.get('plans', N)).toBeUndefined();
    expect(d.engine.getStatus()).toMatchObject({ state: 'synced', rejected: 0 });
  });

  it('an expired session is reported as needing sign-in and keeps the queue', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('habits', H, {}, habitDefaults);
    s.failNext = [{ kind: 'auth', message: 'JWT expired' }];
    await d.engine.sync();
    expect(d.engine.getStatus()).toMatchObject({ state: 'failed', needsSignIn: true, pending: 1 });
  });

  it('a local storage failure is surfaced, not hidden', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.storage.failNextCommit = true;
    d.engine.upsert('habits', H, {}, habitDefaults);
    await d.engine.flushLocal();
    expect(d.engine.getStatus().state).toBe('failed');
    expect(d.engine.getStatus().error).toMatch(/could not save on this device/i);
  });
});

describe('sign-out', () => {
  it('clearLocal wipes cached data and the queue', async () => {
    const s = new FakeServer();
    const d = await makeDevice(s);
    d.engine.upsert('journal_entries', 'bbbbbbbb-0000-4000-8000-000000000008', { body: 'private' }, journalDefaults);
    await d.engine.flushLocal();
    await d.engine.clearLocal();
    expect(d.engine.rows('journal_entries')).toHaveLength(0);
    expect(d.engine.getStatus().pending).toBe(0);
    expect((await d.storage.load()).mutations).toHaveLength(0);
    expect(JSON.stringify([...d.storage.rows.values()])).not.toContain('private');
  });
});

describe('drafts', () => {
  it('stores and clears unsaved text', async () => {
    const d = await makeDevice(new FakeServer());
    await d.engine.putDraft('journal:new', 'half a thought');
    expect(await d.engine.getDraft('journal:new')).toBe('half a thought');
    await d.engine.deleteDraft('journal:new');
    expect(await d.engine.getDraft('journal:new')).toBeNull();
  });
});

describe('type sanity', () => {
  it('exposes typed rows', async () => {
    const d = await makeDevice(new FakeServer());
    d.engine.upsert('habits', H, { name: 'Typed' }, habitDefaults);
    const h: Habit | undefined = d.engine.get('habits', H);
    expect(h?.name).toBe('Typed');
    const g: readonly GratitudeEntry[] = d.engine.rows('gratitude_entries');
    expect(g).toHaveLength(0);
  });
});
