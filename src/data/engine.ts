/**
 * SyncEngine: the local-first data layer.
 *
 *  - Reads come from memory (loaded from IndexedDB at start-up), so the UI is instant and
 *    works offline.
 *  - Writes change memory immediately (optimistic), are saved to IndexedDB, and are queued as
 *    a "mutation". Several edits to one record before it syncs are coalesced into one.
 *  - sync() pushes the queue to the cloud database, then pulls changes made elsewhere.
 *  - A record is only treated as saved once the server has confirmed it. Until then it counts
 *    as "pending" and the UI shows it honestly.
 *  - If another device changed the same record, a three-way merge decides what happens
 *    (see merge.ts). Disagreements are kept as conflicts for the user to settle.
 */
import { TABLES, type TableName, type TableMap } from '@/types/db';
import { uuid } from '@/lib/uuid';
import { deepEqual, threeWayMerge, type AnyRow } from './merge';
import { TABLE_CONFIG, isServerManaged } from './schema';
import type { ConflictRecord, Mutation, Remote, RemoteError, Storage, StorageOp } from './types';

export type SyncState = 'synced' | 'syncing' | 'offline' | 'failed';
export interface SyncStatus {
  state: SyncState;
  /** records waiting to be saved to the cloud */
  pending: number;
  /** records the server refused (need attention) */
  rejected: number;
  conflicts: number;
  lastSyncedAt: string | null;
  error: string | null;
  /** true when the failure is a sign-in problem rather than a data problem */
  needsSignIn: boolean;
}

export interface EngineOptions {
  userId: string;
  storage: Storage;
  remote: Remote;
  now?: () => Date;
  /** how far back each pull re-reads, to tolerate commits that land out of order (default 5 min) */
  overlapMs?: number;
  pageSize?: number;
  /** timer hook (tests replace it to run instantly) */
  schedule?: (fn: () => void, ms: number) => () => void;
  /** debounce before an edit triggers a sync (default 400ms) */
  syncDelayMs?: number;
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

type Listener = () => void;

export class SyncEngine {
  readonly userId: string;
  private storage: Storage;
  private remote: Remote;
  private now: () => Date;
  private overlapMs: number;
  private pageSize: number;
  private schedule: (fn: () => void, ms: number) => () => void;
  private syncDelayMs: number;

  private tables = new Map<TableName, Map<string, AnyRow>>();
  private liveCache = new Map<TableName, readonly AnyRow[]>();
  private mutations = new Map<string, Mutation>();
  private conflicts = new Map<string, ConflictRecord>();
  private meta: Record<string, string> = {};
  private seq = 1;

  private listeners = new Set<Listener>();
  private tableListeners = new Map<TableName, Set<Listener>>();
  private persistChain: Promise<void> = Promise.resolve();
  private statusCache: SyncStatus;

  private ready = false;
  private destroyed = false;
  private syncing = false;
  private syncAgain = false;
  private syncPromise: Promise<void> = Promise.resolve();
  private halted = false;
  private offline = false;
  private lastError: RemoteError | null = null;
  private storageError: string | null = null;
  private retries = 0;
  private cancelRetry: (() => void) | null = null;
  private cancelDebounce: (() => void) | null = null;
  private lastSyncedAt: string | null = null;

  constructor(opts: EngineOptions) {
    this.userId = opts.userId;
    this.storage = opts.storage;
    this.remote = opts.remote;
    this.now = opts.now ?? (() => new Date());
    this.overlapMs = opts.overlapMs ?? 5 * 60_000;
    this.pageSize = opts.pageSize ?? 1000;
    this.schedule = opts.schedule ?? defaultSchedule;
    this.syncDelayMs = opts.syncDelayMs ?? 400;
    for (const t of TABLES) this.tables.set(t, new Map());
    this.statusCache = this.computeStatus();
  }

  // -------------------------------------------------------------------------
  // lifecycle
  // -------------------------------------------------------------------------
  async init(): Promise<void> {
    const snap = await this.storage.load();
    for (const t of TABLES) {
      const m = this.tables.get(t)!;
      for (const r of snap.rows[t] ?? []) m.set(String(r.id), r);
    }
    for (const mu of snap.mutations) { this.mutations.set(mu.key, mu); this.seq = Math.max(this.seq, mu.seq + 1); }
    for (const c of snap.conflicts) this.conflicts.set(c.id, c);
    this.meta = snap.meta;
    this.lastSyncedAt = snap.meta.lastSyncedAt ?? null;
    this.ready = true;
    this.liveCache.clear();
    this.emit(TABLES);
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelRetry?.(); this.cancelDebounce?.();
    this.listeners.clear(); this.tableListeners.clear();
    this.storage.close();
  }

  /** Wipe this user's data from this device (used on sign-out). */
  async clearLocal(): Promise<void> {
    this.cancelRetry?.(); this.cancelDebounce?.();
    await this.persistChain.catch(() => {});
    await this.storage.clear();
    for (const t of TABLES) this.tables.get(t)!.clear();
    this.mutations.clear(); this.conflicts.clear(); this.meta = {}; this.liveCache.clear();
    this.lastSyncedAt = null;
    this.emit(TABLES);
  }

  /** Resolves when everything written so far has been saved to this device's storage. */
  flushLocal(): Promise<void> { return this.persistChain; }

  // -------------------------------------------------------------------------
  // subscriptions (React: useSyncExternalStore)
  // -------------------------------------------------------------------------
  subscribe = (l: Listener): (() => void) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  subscribeTable(t: TableName, l: Listener): () => void {
    let s = this.tableListeners.get(t);
    if (!s) this.tableListeners.set(t, (s = new Set()));
    s.add(l);
    return () => s!.delete(l);
  }
  private emit(changed: readonly TableName[]) {
    for (const t of changed) this.liveCache.delete(t);
    this.statusCache = this.computeStatus();
    for (const t of changed) this.tableListeners.get(t)?.forEach(l => l());
    this.listeners.forEach(l => l());
  }
  private emitStatus() { this.statusCache = this.computeStatus(); this.listeners.forEach(l => l()); }

  // -------------------------------------------------------------------------
  // reading
  // -------------------------------------------------------------------------
  /** Live (not deleted) records of a table. The array identity is stable until the table changes. */
  rows<T extends TableName>(table: T): readonly TableMap[T][] {
    let list = this.liveCache.get(table);
    if (!list) {
      list = [...this.tables.get(table)!.values()].filter(r => !r.deleted_at);
      this.liveCache.set(table, list);
    }
    return list as unknown as readonly TableMap[T][];
  }
  /** One record by id, including deleted ones. */
  get<T extends TableName>(table: T, id: string): TableMap[T] | undefined {
    return this.tables.get(table)!.get(id) as unknown as TableMap[T] | undefined;
  }
  getConflicts(): readonly ConflictRecord[] { return [...this.conflicts.values()]; }
  getRejected(): readonly Mutation[] { return [...this.mutations.values()].filter(m => m.status === 'rejected'); }
  hasPending(table: TableName, id: string): boolean { return this.mutations.has(`${table}:${id}`); }

  getStatus(): SyncStatus { return this.statusCache; }

  private computeStatus(): SyncStatus {
    const all = [...this.mutations.values()];
    const pending = all.filter(m => m.status === 'pending').length;
    const rejected = all.length - pending;
    const failedMsg = this.storageError ?? (this.lastError && this.lastError.kind !== 'network' ? this.lastError.message : null)
      ?? (rejected > 0 ? 'Some changes could not be saved.' : null);
    let state: SyncState;
    if (this.offline) state = 'offline';
    else if (this.syncing) state = 'syncing';
    else if (failedMsg) state = 'failed';
    else if (pending > 0) state = 'syncing';
    else state = 'synced';
    return {
      state, pending, rejected, conflicts: this.conflicts.size, lastSyncedAt: this.lastSyncedAt,
      error: state === 'failed' ? failedMsg : null,
      needsSignIn: this.lastError?.kind === 'auth',
    };
  }

  // -------------------------------------------------------------------------
  // writing (local first)
  // -------------------------------------------------------------------------
  /**
   * Create or change a record. `create` supplies defaults and is required when the record does
   * not exist yet. Returns the new local version of the record immediately.
   */
  upsert<T extends TableName>(table: T, id: string, patch: Partial<TableMap[T]> | AnyRow, create?: AnyRow): TableMap[T] {
    if (!this.ready) throw new Error('Data layer is not ready yet.');
    const cfg = TABLE_CONFIG[table];
    const nowIso = this.now().toISOString();
    const clean: AnyRow = {};
    for (const [k, v] of Object.entries(patch)) if (!isServerManaged(k) && v !== undefined) clean[k] = v;

    const store = this.tables.get(table)!;
    const existing = store.get(id);
    const key = `${table}:${id}`;
    const ops: StorageOp[] = [];
    let row: AnyRow;

    if (!existing) {
      if (!create) throw new Error(`Cannot create ${table} record without defaults.`);
      row = {
        ...create, ...clean, id,
        ...(cfg.hasUserId ? { user_id: this.userId } : {}),
        created_at: nowIso, updated_at: nowIso, version: 0,
        ...(cfg.appendOnly ? {} : { deleted_at: (clean.deleted_at as string | null | undefined) ?? null }),
      };
      const payload: AnyRow = { ...row };
      delete payload.version; delete payload.updated_at;
      const defaults: AnyRow = { ...create, ...(cfg.appendOnly ? {} : { deleted_at: null }) };
      const m: Mutation = { key, table, row_id: id, op: 'insert', patch: payload, base: null, defaults, seq: this.seq++, rev: 1, attempts: 0, status: 'pending', created_at: nowIso };
      this.mutations.set(key, m);
      ops.push({ type: 'putMutation', mutation: m });
    } else {
      if (cfg.appendOnly) return existing as unknown as TableMap[T]; // ledger records are immutable
      const changed: AnyRow = {};
      for (const [k, v] of Object.entries(clean)) if (!deepEqual(existing[k], v)) changed[k] = v;
      if (Object.keys(changed).length === 0) return existing as unknown as TableMap[T];
      row = { ...existing, ...changed, updated_at: nowIso };
      const pend = this.mutations.get(key);
      if (pend) {
        const m: Mutation = { ...pend, patch: { ...pend.patch, ...changed }, rev: pend.rev + 1, status: 'pending', error: undefined, attempts: 0 };
        this.mutations.set(key, m);
        ops.push({ type: 'putMutation', mutation: m });
      } else {
        const m: Mutation = { key, table, row_id: id, op: 'update', patch: changed, base: structuredClone(existing), seq: this.seq++, rev: 1, attempts: 0, status: 'pending', created_at: nowIso };
        this.mutations.set(key, m);
        ops.push({ type: 'putMutation', mutation: m });
      }
    }
    store.set(id, row);
    ops.push({ type: 'putRow', table, row });
    this.persist(ops);
    this.emit([table]);
    this.requestSync();
    return row as unknown as TableMap[T];
  }

  /** Delete a record: marks it deleted and clears its private content (a "tombstone"). */
  remove<T extends TableName>(table: T, id: string): void {
    const cfg = TABLE_CONFIG[table];
    if (cfg.appendOnly) throw new Error(`${table} records cannot be deleted.`);
    const existing = this.tables.get(table)!.get(id);
    if (!existing || existing.deleted_at) return;
    this.upsert(table, id, { ...cfg.wipe, deleted_at: this.now().toISOString() });
  }

  private persist(ops: StorageOp[]) {
    this.persistChain = this.persistChain
      .then(() => this.storage.commit(ops))
      .then(() => { if (this.storageError) { this.storageError = null; this.emitStatus(); } })
      .catch(e => {
        // Could not save to this device (e.g. storage full). Say so; do not pretend it is safe.
        this.storageError = `Could not save on this device: ${e instanceof Error ? e.message : String(e)}`;
        this.emitStatus();
      });
  }

  // -------------------------------------------------------------------------
  // sync
  // -------------------------------------------------------------------------
  /** Ask for a sync soon (debounced). Safe to call as often as you like. */
  requestSync(delay = this.syncDelayMs): void {
    if (this.destroyed || !this.ready) return;
    this.cancelDebounce?.();
    this.cancelDebounce = this.schedule(() => { this.cancelDebounce = null; void this.sync(); }, delay);
  }

  /** The browser reports it went offline/online. (navigator.onLine is only a hint; real failures also count.) */
  setBrowserOnline(online: boolean): void {
    if (online) { this.offline = false; this.retries = 0; this.emitStatus(); this.requestSync(0); }
    else { this.offline = true; this.emitStatus(); }
  }

  sync(): Promise<void> {
    if (this.destroyed || !this.ready) return Promise.resolve();
    if (this.syncing) { this.syncAgain = true; return this.syncPromise; }
    this.cancelRetry?.(); this.cancelRetry = null;
    this.syncing = true;
    this.emitStatus();
    this.syncPromise = (async () => {
      try {
        do {
          this.syncAgain = false; this.halted = false;
          await this.pushAll();
          if (!this.halted) await this.pullAll();
        } while (this.syncAgain && !this.halted && !this.destroyed);
      } catch (e) {
        this.lastError = { kind: 'unknown', message: e instanceof Error ? e.message : String(e) };
      } finally {
        this.syncing = false;
        this.finishSync();
      }
    })();
    return this.syncPromise;
  }

  private finishSync() {
    const hasPending = [...this.mutations.values()].some(m => m.status === 'pending');
    if (this.halted && (this.offline || this.lastError?.kind === 'transient') && !this.destroyed) {
      // try again later with exponential backoff (2s, 4s, ... max 60s)
      const delay = Math.min(60_000, 2000 * 2 ** this.retries++);
      this.cancelRetry = this.schedule(() => { this.cancelRetry = null; void this.sync(); }, delay);
    } else if (!this.halted) {
      this.retries = 0;
      if (hasPending && !this.destroyed && !this.lastError) this.requestSync(1000);
    }
    this.emitStatus();
  }

  private handleError(err: RemoteError): 'halt' | 'reject' | 'duplicate' {
    switch (err.kind) {
      case 'network': this.offline = true; this.lastError = null; this.halted = true; return 'halt';
      case 'auth': this.lastError = err; this.halted = true; return 'halt';
      case 'transient': case 'unknown': this.lastError = err; this.halted = true; return 'halt';
      case 'duplicate': return 'duplicate';
      default: return 'reject';
    }
  }
  private markOnline() { if (this.offline || this.lastError) { this.offline = false; this.lastError = null; } }

  // ---- push ---------------------------------------------------------------
  private async pushAll(): Promise<void> {
    const queue = [...this.mutations.values()].filter(m => m.status === 'pending').sort((a, b) => a.seq - b.seq);
    for (const m of queue) {
      if (this.destroyed || this.halted) return;
      if (this.mutations.get(m.key) !== m && !this.mutations.has(m.key)) continue;
      await this.pushOne(this.mutations.get(m.key)!);
    }
  }

  private payloadOf(m: Mutation): AnyRow {
    const p: AnyRow = {};
    for (const [k, v] of Object.entries(m.patch)) if (m.op === 'insert' ? !['version', 'updated_at'].includes(k) : !isServerManaged(k)) p[k] = v;
    return p;
  }

  private async pushOne(m: Mutation): Promise<void> {
    const sent = { patch: structuredClone(m.patch), rev: m.rev };
    const res = m.op === 'insert'
      ? await this.remote.insert(m.table, this.payloadOf(m))
      : await this.remote.update(m.table, m.row_id, this.payloadOf(m), Number(m.base?.version ?? 0));

    if (res.ok) {
      this.markOnline();
      if (res.data) { this.ack(m, sent, res.data, []); return; }
      await this.resolveAgainstServer(m, sent);   // update matched nothing: the record moved on
      return;
    }
    const action = this.handleError(res.error);
    if (action === 'halt') { this.bumpAttempts(m); return; }
    if (action === 'duplicate') { await this.resolveAgainstServer(m, sent); return; }
    this.reject(m, res.error.message);
  }

  /** The server's copy differs from what we based our edit on: fetch it, merge, and retry. */
  private async resolveAgainstServer(m: Mutation, sent: { patch: AnyRow; rev: number }): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const f = await this.remote.fetchById(m.table, m.row_id);
      if (!f.ok) {
        const a = this.handleError(f.error);
        if (a === 'halt') { this.bumpAttempts(m); return; }
        this.reject(m, f.error.message); return;
      }
      this.markOnline();
      const server = f.data;

      if (!server) {
        // The record no longer exists on the server. Bring it back from our complete local copy.
        const local = this.tables.get(m.table)!.get(m.row_id);
        if (!local) { this.dropMutation(m); return; }
        const ins = await this.remote.insert(m.table, this.insertPayload(m.table, local));
        if (ins.ok) { this.ack(m, sent, ins.data, []); return; }
        const a = this.handleError(ins.error);
        if (a === 'halt') { this.bumpAttempts(m); return; }
        if (a === 'duplicate') continue;
        this.reject(m, ins.error.message); return;
      }

      const { apply, conflicts } = m.op === 'insert'
        ? threeWayMerge(m.defaults ?? null, sent.patch, server, { create: true })
        : threeWayMerge(m.base, sent.patch, server);
      const found = conflicts.map(c => this.recordConflict(m, c));

      if (Object.keys(apply).length === 0) { this.ack(m, sent, server, found); return; }

      const upd = await this.remote.update(m.table, m.row_id, apply, Number(server.version));
      if (upd.ok && upd.data) { this.ack(m, sent, upd.data, found); return; }
      if (upd.ok) continue;                       // raced with another edit: fetch again and re-merge
      const a = this.handleError(upd.error);
      if (a === 'halt') { this.bumpAttempts(m); return; }
      this.reject(m, upd.error.message); return;
    }
    // Kept racing: leave it queued and try again on the next sync.
  }

  private insertPayload(table: TableName, row: AnyRow): AnyRow {
    const p = { ...row }; delete p.version; delete p.updated_at; void table; return p;
  }

  private recordConflict(m: Mutation, c: { field: string; local: unknown; remote: unknown }): ConflictRecord {
    const id = `${m.table}:${m.row_id}:${c.field}`;
    const rec: ConflictRecord = { id, table: m.table, row_id: m.row_id, field: c.field, local: c.local, remote: c.remote, created_at: this.now().toISOString() };
    this.conflicts.set(id, rec);
    this.persist([{ type: 'putConflict', conflict: rec }]);
    return rec;
  }

  /** The server confirmed. Adopt its copy; keep any edits made while the request was in flight. */
  private ack(m: Mutation, sent: { patch: AnyRow; rev: number }, server: AnyRow, _found: ConflictRecord[]): void {
    const cur = this.mutations.get(m.key);
    const ops: StorageOp[] = [];
    let effective: AnyRow = server;

    if (cur && cur.rev !== sent.rev) {
      const newer: AnyRow = {};
      for (const [k, v] of Object.entries(cur.patch)) if (!(k in sent.patch) || !deepEqual(v, sent.patch[k])) newer[k] = v;
      if (Object.keys(newer).length > 0) {
        const next: Mutation = { ...cur, op: 'update', patch: newer, base: structuredClone(server), attempts: 0, status: 'pending', error: undefined };
        this.mutations.set(m.key, next);
        ops.push({ type: 'putMutation', mutation: next });
        effective = { ...server, ...newer };
      } else { this.mutations.delete(m.key); ops.push({ type: 'deleteMutation', key: m.key }); }
    } else {
      this.mutations.delete(m.key); ops.push({ type: 'deleteMutation', key: m.key });
    }
    this.tables.get(m.table)!.set(m.row_id, effective);
    ops.push({ type: 'putRow', table: m.table, row: effective });
    this.persist(ops);
    this.emit([m.table]);
  }

  private bumpAttempts(m: Mutation) {
    const cur = this.mutations.get(m.key);
    if (!cur) return;
    const next = { ...cur, attempts: cur.attempts + 1 };
    this.mutations.set(m.key, next);
    this.persist([{ type: 'putMutation', mutation: next }]);
  }

  private reject(m: Mutation, message: string) {
    const cur = this.mutations.get(m.key);
    if (!cur) return;
    const next: Mutation = { ...cur, status: 'rejected', error: message };
    this.mutations.set(m.key, next);
    this.persist([{ type: 'putMutation', mutation: next }]);
    this.emitStatus();
  }

  private dropMutation(m: Mutation) {
    this.mutations.delete(m.key);
    this.persist([{ type: 'deleteMutation', key: m.key }]);
    this.emit([m.table]);
  }

  // ---- pull ---------------------------------------------------------------
  private async pullAll(): Promise<void> {
    for (const table of TABLES) {
      if (this.destroyed || this.halted) return;
      const cursorKey = `cursor:${table}`;
      const cursor = this.meta[cursorKey] ?? null;
      const since = cursor ? new Date(Date.parse(cursor) - this.overlapMs).toISOString() : null;
      let offset = 0;
      let maxUpdated = cursor;
      let changed = false;
      for (;;) {
        const res = await this.remote.pull(table, since, offset, this.pageSize);
        if (!res.ok) {
          const a = this.handleError(res.error);
          if (a === 'halt') return;
          this.lastError = res.error; return;
        }
        this.markOnline();
        for (const row of res.data) {
          if (this.applyRemote(table, row)) changed = true;
          const u = String(row.updated_at ?? '');
          if (u && (!maxUpdated || u > maxUpdated)) maxUpdated = u;
        }
        if (res.data.length < this.pageSize) break;
        offset += this.pageSize;
      }
      if (maxUpdated && maxUpdated !== cursor) {
        this.meta[cursorKey] = maxUpdated;
        this.persist([{ type: 'setMeta', key: cursorKey, value: maxUpdated }]);
      }
      if (changed) this.emit([table]);
    }
    this.lastSyncedAt = this.now().toISOString();
    this.meta.lastSyncedAt = this.lastSyncedAt;
    this.persist([{ type: 'setMeta', key: 'lastSyncedAt', value: this.lastSyncedAt }]);
  }

  private applyRemote(table: TableName, row: AnyRow): boolean {
    const id = String(row.id);
    if (this.mutations.has(`${table}:${id}`)) return false;     // local edits pending: resolved when they are pushed
    const store = this.tables.get(table)!;
    const local = store.get(id);
    if (local && Number(local.version) >= Number(row.version)) return false;
    store.set(id, row);
    this.persist([{ type: 'putRow', table, row }]);
    return true;
  }

  // -------------------------------------------------------------------------
  // conflicts and rejected changes
  // -------------------------------------------------------------------------
  /** keep = 'mine' re-applies the local value; 'theirs' keeps what the other device saved. */
  resolveConflict(id: string, keep: 'mine' | 'theirs'): void {
    const c = this.conflicts.get(id);
    if (!c) return;
    this.conflicts.delete(id);
    this.persist([{ type: 'deleteConflict', id }]);
    if (keep === 'mine') {
      const row = this.tables.get(c.table)!.get(c.row_id);
      if (row) this.upsert(c.table, c.row_id, { [c.field]: c.local });
    }
    this.emitStatus();
  }

  /** Throw away a change the server refused and show the server's version again. */
  discardRejected(key: string): void {
    const m = this.mutations.get(key);
    if (!m) return;
    this.mutations.delete(key);
    const ops: StorageOp[] = [{ type: 'deleteMutation', key }];
    const store = this.tables.get(m.table)!;
    if (m.op === 'insert' || !m.base) store.delete(m.row_id);
    else { store.set(m.row_id, m.base); ops.push({ type: 'putRow', table: m.table, row: m.base }); }
    this.persist(ops);
    this.emit([m.table]);
  }

  /** Try rejected changes again (e.g. after the user fixed the data). */
  retryRejected(): void {
    for (const [k, m] of this.mutations) {
      if (m.status === 'rejected') {
        const next: Mutation = { ...m, status: 'pending', error: undefined, attempts: 0 };
        this.mutations.set(k, next);
        this.persist([{ type: 'putMutation', mutation: next }]);
      }
    }
    this.lastError = null;
    this.emitStatus();
    this.requestSync(0);
  }

  // ---- drafts (unsaved journal text etc.) ----------------------------------
  getDraft(key: string) { return this.storage.getDraft(key); }
  putDraft(key: string, value: string) { return this.storage.putDraft(key, value); }
  deleteDraft(key: string) { return this.storage.deleteDraft(key); }

  /** Helper for tests/UI that need a fresh id. */
  newId(): string { return uuid(); }
}
