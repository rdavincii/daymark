/**
 * Device storage for the offline cache and pending-change queue.
 * IdbStorage uses IndexedDB (one database per user, so accounts never mix on a shared device).
 * MemoryStorage is a drop-in used by tests.
 */
import { openDB, deleteDB, type IDBPDatabase } from 'idb';
import { TABLES, type TableName } from '@/types/db';
import type { AnyRow } from './merge';
import type { ConflictRecord, Mutation, Snapshot, Storage, StorageOp } from './types';

// v2 added the workout tables. Upgrades create only the stores that are missing, so v1 data is untouched.
const DB_VERSION = 2;
export const dbNameFor = (userId: string) => `daymark-${userId}`;

export class IdbStorage implements Storage {
  private dbp: Promise<IDBPDatabase> | null = null;
  constructor(private userId: string) {}

  private db(): Promise<IDBPDatabase> {
    this.dbp ??= openDB(dbNameFor(this.userId), DB_VERSION, {
      upgrade(db) {
        const has = (n: string) => db.objectStoreNames.contains(n);
        for (const t of TABLES) if (!has(t)) db.createObjectStore(t, { keyPath: 'id' });
        if (!has('mutations')) db.createObjectStore('mutations', { keyPath: 'key' });
        if (!has('conflicts')) db.createObjectStore('conflicts', { keyPath: 'id' });
        if (!has('meta')) db.createObjectStore('meta');
        if (!has('drafts')) db.createObjectStore('drafts');
      },
    });
    return this.dbp;
  }

  async load(): Promise<Snapshot> {
    const db = await this.db();
    const tx = db.transaction([...TABLES, 'mutations', 'conflicts', 'meta'], 'readonly');
    const rows: Snapshot['rows'] = {};
    for (const t of TABLES) rows[t] = (await tx.objectStore(t).getAll()) as AnyRow[];
    const mutations = (await tx.objectStore('mutations').getAll()) as Mutation[];
    const conflicts = (await tx.objectStore('conflicts').getAll()) as ConflictRecord[];
    const metaStore = tx.objectStore('meta');
    const keys = await metaStore.getAllKeys();
    const meta: Record<string, string> = {};
    for (const k of keys) meta[String(k)] = (await metaStore.get(k)) as string;
    await tx.done;
    return { rows, mutations, conflicts, meta };
  }

  async commit(ops: StorageOp[]): Promise<void> {
    if (ops.length === 0) return;
    const db = await this.db();
    const tx = db.transaction([...TABLES, 'mutations', 'conflicts', 'meta'], 'readwrite');
    for (const op of ops) {
      switch (op.type) {
        case 'putRow': void tx.objectStore(op.table).put(op.row); break;
        case 'putMutation': void tx.objectStore('mutations').put(op.mutation); break;
        case 'deleteMutation': void tx.objectStore('mutations').delete(op.key); break;
        case 'putConflict': void tx.objectStore('conflicts').put(op.conflict); break;
        case 'deleteConflict': void tx.objectStore('conflicts').delete(op.id); break;
        case 'setMeta': void tx.objectStore('meta').put(op.value, op.key); break;
      }
    }
    await tx.done; // resolves only when the whole transaction has committed
  }

  async getDraft(key: string) { return ((await (await this.db()).get('drafts', key)) as string | undefined) ?? null; }
  async putDraft(key: string, value: string) { await (await this.db()).put('drafts', value, key); }
  async deleteDraft(key: string) { await (await this.db()).delete('drafts', key); }

  async clear(): Promise<void> {
    this.close();
    await deleteDB(dbNameFor(this.userId));
  }

  close() {
    void this.dbp?.then(d => d.close()).catch(() => {});
    this.dbp = null;
  }
}

export class MemoryStorage implements Storage {
  rows = new Map<TableName, Map<string, AnyRow>>();
  mutations = new Map<string, Mutation>();
  conflicts = new Map<string, ConflictRecord>();
  meta = new Map<string, string>();
  drafts = new Map<string, string>();
  /** Set to make the next commit fail (tests for storage errors). */
  failNextCommit = false;

  async load(): Promise<Snapshot> {
    const rows: Snapshot['rows'] = {};
    for (const [t, m] of this.rows) rows[t] = [...m.values()].map(r => structuredClone(r));
    return {
      rows,
      mutations: [...this.mutations.values()].map(m => structuredClone(m)),
      conflicts: [...this.conflicts.values()].map(c => structuredClone(c)),
      meta: Object.fromEntries(this.meta),
    };
  }
  async commit(ops: StorageOp[]): Promise<void> {
    if (this.failNextCommit) { this.failNextCommit = false; throw new Error('QuotaExceededError (simulated)'); }
    for (const op of ops) {
      switch (op.type) {
        case 'putRow': { let m = this.rows.get(op.table); if (!m) this.rows.set(op.table, (m = new Map())); m.set(String(op.row.id), structuredClone(op.row)); break; }
        case 'putMutation': this.mutations.set(op.mutation.key, structuredClone(op.mutation)); break;
        case 'deleteMutation': this.mutations.delete(op.key); break;
        case 'putConflict': this.conflicts.set(op.conflict.id, structuredClone(op.conflict)); break;
        case 'deleteConflict': this.conflicts.delete(op.id); break;
        case 'setMeta': this.meta.set(op.key, op.value); break;
      }
    }
  }
  async getDraft(key: string) { return this.drafts.get(key) ?? null; }
  async putDraft(key: string, value: string) { this.drafts.set(key, value); }
  async deleteDraft(key: string) { this.drafts.delete(key); }
  async clear() { this.rows.clear(); this.mutations.clear(); this.conflicts.clear(); this.meta.clear(); this.drafts.clear(); }
  close() {}
}
