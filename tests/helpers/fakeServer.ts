/**
 * An in-memory stand-in for the Supabase database that behaves like the real one where it
 * matters for sync: versions bump on update, ids and natural keys are unique, deletes wipe
 * private content, constraint violations are rejected, and the network can fail.
 */
import { TABLES, type TableName } from '@/types/db';
import { TABLE_CONFIG, normalizeRow } from '@/data/schema';
import type { AnyRow } from '@/data/merge';
import type { Remote, RemoteError, RemoteResult } from '@/data/types';
import { SyncEngine } from '@/data/engine';
import { MemoryStorage } from '@/data/storage';

const NATURAL_KEYS: Partial<Record<TableName, string[]>> = {
  habit_completions: ['habit_id', 'local_date'],
  gratitude_entries: ['user_id', 'local_date'],
  daily_checkins: ['user_id', 'local_date'],
  xp_events: ['user_id', 'event_key'],
  achievements: ['user_id', 'key'],
};

export class FakeServer {
  tables = new Map<TableName, Map<string, AnyRow>>();
  online = true;
  private tick = 0;
  /** inject an error for the next N calls (any method) */
  failNext: RemoteError[] = [];
  /** do the write but pretend the response was lost (network error) - once */
  loseNextResponse = false;
  calls: { method: string; table: TableName; id?: string }[] = [];
  base = Date.parse('2026-10-22T08:00:00.000Z');

  constructor() { for (const t of TABLES) this.tables.set(t, new Map()); }

  private stamp(): string { return new Date(this.base + ++this.tick).toISOString(); }
  count(table: TableName) { return this.tables.get(table)!.size; }
  row(table: TableName, id: string) { return this.tables.get(table)!.get(id); }
  all(table: TableName) { return [...this.tables.get(table)!.values()]; }

  private gate<T>(method: string, table: TableName, id?: string): RemoteResult<T> | null {
    this.calls.push({ method, table, id });
    if (!this.online) return { ok: false, error: { kind: 'network', message: 'TypeError: Failed to fetch' } };
    const f = this.failNext.shift();
    if (f) return { ok: false, error: f };
    return null;
  }

  private validate(table: TableName, row: AnyRow): RemoteError | null {
    const bad = (m: string): RemoteError => ({ kind: 'invalid', code: '23514', message: m });
    if (table === 'plans') {
      if (typeof row.title !== 'string' || row.title.length < 1 || row.title.length > 200) return bad('plans_title_check');
    }
    if (table === 'habits' && (typeof row.name !== 'string' || row.name.length < 1 || row.name.length > 80)) return bad('habits_name_check');
    if (table === 'journal_entries' && typeof row.body === 'string' && row.body.length > 20000) return bad('journal_body_check');
    return null;
  }

  remoteFor(userId: string): Remote {
    const self = this;
    return {
      async insert(table, row): Promise<RemoteResult<AnyRow>> {
        const g = self.gate<AnyRow>('insert', table, String(row.id)); if (g) return g;
        const store = self.tables.get(table)!;
        const invalid = self.validate(table, row); if (invalid) return { ok: false, error: invalid };
        if (store.has(String(row.id))) return { ok: false, error: { kind: 'duplicate', code: '23505', message: 'duplicate key (pk)' } };
        const nk = NATURAL_KEYS[table];
        const full: AnyRow = { ...row, ...(TABLE_CONFIG[table].hasUserId ? { user_id: userId } : {}) };
        if (nk) for (const r of store.values()) if (nk.every(k => r[k] === full[k])) return { ok: false, error: { kind: 'duplicate', code: '23505', message: 'duplicate key (natural)' } };
        const stored: AnyRow = { ...full, version: 1, updated_at: self.stamp(), created_at: full.created_at ?? self.stamp() };
        if (!TABLE_CONFIG[table].appendOnly && stored.deleted_at === undefined) stored.deleted_at = null;
        store.set(String(row.id), stored);
        if (self.loseNextResponse) { self.loseNextResponse = false; return { ok: false, error: { kind: 'network', message: 'Load failed' } }; }
        return { ok: true, data: normalizeRow(table, structuredClone(stored)) };
      },
      async update(table, id, patch, baseVersion): Promise<RemoteResult<AnyRow | null>> {
        const g = self.gate<AnyRow | null>('update', table, id); if (g) return g;
        const store = self.tables.get(table)!;
        const cur = store.get(id);
        if (!cur || Number(cur.version) !== baseVersion) return { ok: true, data: null };
        const next: AnyRow = { ...cur, ...patch };
        const invalid = self.validate(table, next); if (invalid) return { ok: false, error: invalid };
        if (next.deleted_at) Object.assign(next, TABLE_CONFIG[table].wipe);          // the database's wipe trigger
        next.id = cur.id; next.user_id = cur.user_id; next.created_at = cur.created_at;
        next.version = Number(cur.version) + 1; next.updated_at = self.stamp();
        store.set(id, next);
        if (self.loseNextResponse) { self.loseNextResponse = false; return { ok: false, error: { kind: 'network', message: 'Load failed' } }; }
        return { ok: true, data: normalizeRow(table, structuredClone(next)) };
      },
      async fetchById(table, id): Promise<RemoteResult<AnyRow | null>> {
        const g = self.gate<AnyRow | null>('fetch', table, id); if (g) return g;
        const r = self.tables.get(table)!.get(id);
        return { ok: true, data: r ? normalizeRow(table, structuredClone(r)) : null };
      },
      async pull(table, since, offset, limit): Promise<RemoteResult<AnyRow[]>> {
        const g = self.gate<AnyRow[]>('pull', table); if (g) return g;
        const rows = [...self.tables.get(table)!.values()]
          .filter(r => !since || String(r.updated_at) >= since)
          .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)) || String(a.id).localeCompare(String(b.id)))
          .slice(offset, offset + limit);
        return { ok: true, data: rows.map(r => normalizeRow(table, structuredClone(r))) };
      },
    };
  }
}

export interface Device {
  engine: SyncEngine;
  storage: MemoryStorage;
  timers: { fn: () => void; ms: number; cancelled: boolean }[];
  runTimers(): Promise<void>;
  clock: { now: Date };
}

export const USER = '11111111-1111-4111-8111-111111111111';

export async function makeDevice(server: FakeServer, opts: { storage?: MemoryStorage; user?: string; pageSize?: number } = {}): Promise<Device> {
  const storage = opts.storage ?? new MemoryStorage();
  const timers: Device['timers'] = [];
  const clock = { now: new Date('2026-10-22T09:00:00.000Z') };
  const engine = new SyncEngine({
    userId: opts.user ?? USER,
    storage,
    remote: server.remoteFor(opts.user ?? USER),
    now: () => new Date(clock.now),
    pageSize: opts.pageSize,
    schedule: (fn, ms) => { const t = { fn, ms, cancelled: false }; timers.push(t); return () => { t.cancelled = true; }; },
  });
  await engine.init();
  return {
    engine, storage, timers, clock,
    async runTimers() {
      const due = timers.splice(0).filter(t => !t.cancelled);
      for (const t of due) t.fn();
      await engine.sync().catch(() => {});
    },
  };
}

export const habitDefaults = {
  name: 'Read', description: null, category: 'learning', icon: 'book', color: null, frequency_type: 'daily', weekdays: [],
  weekly_target: null, target_value: null, target_unit: null, reminder_time: null, start_date: '2026-10-22', archived_at: null, sort_order: 0,
};
export const completionDefaults = { status: 'done', value: null, note: null };
export const gratitudeDefaults = { grateful_1: null, grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null };
export const planDefaults = { title: 'x', notes: null, kind: 'task', plan_date: '2026-10-22', all_day: false, start_time: null, end_time: null, priority: 0, category: null, status: 'open', completed_at: null, recurrence: null, recurrence_until: null, series_id: null };
export const journalDefaults = { local_date: '2026-10-22', title: '', body: '', mood: null };
