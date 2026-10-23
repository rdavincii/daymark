import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { IdbStorage, dbNameFor } from '@/data/storage';
import { SyncEngine } from '@/data/engine';
import { FakeServer, habitDefaults, USER } from './helpers/fakeServer';
import type { Mutation } from '@/data/types';

const mutation = (key: string): Mutation => ({
  key, table: 'habits', row_id: key.split(':')[1]!, op: 'insert', patch: { id: key.split(':')[1] }, base: null,
  seq: 1, rev: 1, attempts: 0, status: 'pending', created_at: '2026-10-22T00:00:00.000Z',
});

describe('IdbStorage (IndexedDB)', () => {
  it('round-trips rows, mutations, conflicts, meta and drafts', async () => {
    const st = new IdbStorage('user-roundtrip');
    await st.commit([
      { type: 'putRow', table: 'habits', row: { id: 'h1', name: 'Read' } },
      { type: 'putMutation', mutation: mutation('habits:h1') },
      { type: 'putConflict', conflict: { id: 'c1', table: 'habits', row_id: 'h1', field: 'name', local: 'a', remote: 'b', created_at: 'x' } },
      { type: 'setMeta', key: 'cursor:habits', value: '2026-10-22T00:00:00Z' },
    ]);
    await st.putDraft('journal:new', 'unsaved words');
    st.close();

    const again = new IdbStorage('user-roundtrip');
    const snap = await again.load();
    expect(snap.rows.habits).toEqual([{ id: 'h1', name: 'Read' }]);
    expect(snap.mutations.map(m => m.key)).toEqual(['habits:h1']);
    expect(snap.conflicts).toHaveLength(1);
    expect(snap.meta['cursor:habits']).toBe('2026-10-22T00:00:00Z');
    expect(await again.getDraft('journal:new')).toBe('unsaved words');
    await again.deleteDraft('journal:new');
    expect(await again.getDraft('journal:new')).toBeNull();
    await again.clear();
  });

  it('deletes mutations and conflicts', async () => {
    const st = new IdbStorage('user-delete');
    await st.commit([{ type: 'putMutation', mutation: mutation('habits:h1') }, { type: 'putConflict', conflict: { id: 'c', table: 'habits', row_id: 'h1', field: 'f', local: 1, remote: 2, created_at: 'x' } }]);
    await st.commit([{ type: 'deleteMutation', key: 'habits:h1' }, { type: 'deleteConflict', id: 'c' }]);
    const snap = await st.load();
    expect(snap.mutations).toHaveLength(0);
    expect(snap.conflicts).toHaveLength(0);
    await st.clear();
  });

  it('keeps each user in a separate database, and clear() erases only that user', async () => {
    const a = new IdbStorage('user-a'), b = new IdbStorage('user-b');
    await a.commit([{ type: 'putRow', table: 'journal_entries', row: { id: 'j1', body: 'A private' } }]);
    await b.commit([{ type: 'putRow', table: 'journal_entries', row: { id: 'j2', body: 'B private' } }]);
    expect(dbNameFor('user-a')).not.toBe(dbNameFor('user-b'));
    expect((await b.load()).rows.journal_entries?.map(r => r.id)).toEqual(['j2']);
    await a.clear();
    const a2 = new IdbStorage('user-a');
    expect((await a2.load()).rows.journal_entries).toEqual([]);
    expect((await b.load()).rows.journal_entries?.map(r => r.id)).toEqual(['j2']);
    await b.clear(); await a2.clear();
  });

  it('a full engine works on IndexedDB and survives a restart with its queue intact', async () => {
    const server = new FakeServer();
    const mk = (storage: IdbStorage) => new SyncEngine({ userId: USER, storage, remote: server.remoteFor(USER), schedule: () => () => {} });

    const e1 = mk(new IdbStorage('user-engine'));
    await e1.init();
    server.online = false;
    e1.upsert('habits', 'aaaaaaaa-0000-4000-8000-0000000000ff', { name: 'Stretch' }, habitDefaults);
    await e1.flushLocal();
    await e1.sync();
    e1.destroy();

    server.online = true;
    const e2 = mk(new IdbStorage('user-engine'));
    await e2.init();
    expect(e2.rows('habits')).toHaveLength(1);
    expect(e2.getStatus().pending).toBe(1);
    await e2.sync();
    expect(e2.getStatus()).toMatchObject({ state: 'synced', pending: 0 });
    expect(server.count('habits')).toBe(1);
    await e2.clearLocal();
  });
});
