/**
 * Per-table knowledge the sync layer needs. Kept in one place and checked by tests so it
 * cannot drift away from the SQL migration unnoticed.
 */
import type { TableName } from '@/types/db';

export interface TableConfig {
  /** Columns that hold private text/data and are cleared when a record is deleted. Mirrors the SQL wipe triggers. */
  wipe: Record<string, unknown>;
  /** Postgres `time` columns: the API returns 'HH:MM:SS', the app uses 'HH:MM'. */
  timeColumns: readonly string[];
  /** Patchable timestamptz columns: normalised to ISO-8601 'Z' so equal instants compare equal. */
  timestampColumns: readonly string[];
  /** Rows can be created and read but never edited or deleted (the reward ledger). */
  appendOnly: boolean;
  /** Does the table have a user_id column? (profiles uses id = user id) */
  hasUserId: boolean;
}

const NONE = { timeColumns: [], timestampColumns: [], appendOnly: false, hasUserId: true } as const;

export const TABLE_CONFIG: Record<TableName, TableConfig> = {
  profiles: { ...NONE, wipe: {}, hasUserId: false },
  habits: { ...NONE, wipe: { name: 'deleted', description: null, target_unit: null, reminder_time: null }, timeColumns: ['reminder_time'], timestampColumns: ['archived_at'] },
  habit_completions: { ...NONE, wipe: { note: null, value: null } },
  plans: { ...NONE, wipe: { title: 'deleted', notes: null, category: null }, timeColumns: ['start_time', 'end_time'], timestampColumns: ['completed_at'] },
  gratitude_entries: {
    ...NONE,
    wipe: { grateful_1: null, grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null },
  },
  journal_entries: { ...NONE, wipe: { title: '', body: '', mood: null } },
  daily_checkins: {
    ...NONE,
    wipe: {
      morning_mood: null, morning_priority: null, morning_meaningful: null, morning_remember: null, morning_completed_at: null,
      evening_mood: null, evening_went_well: null, evening_improve: null, evening_tomorrow: null, evening_completed_at: null,
    },
    timestampColumns: ['morning_completed_at', 'evening_completed_at'],
  },
  xp_events: { ...NONE, wipe: {}, appendOnly: true },
  achievements: { ...NONE, wipe: {}, appendOnly: true },
  workout_routines: { ...NONE, wipe: { name: 'deleted', days: {} } },
  workout_sessions: { ...NONE, wipe: { title: 'deleted', note: null, log: {} }, timestampColumns: ['finished_at'] },
};

/** Columns the database controls. Never sent as part of a patch, never merged. */
export const SERVER_MANAGED = ['id', 'user_id', 'created_at', 'updated_at', 'version'] as const;
export const isServerManaged = (f: string) => (SERVER_MANAGED as readonly string[]).includes(f);

/** Normalise a row coming back from the API into the shape the app stores. */
export function normalizeRow<T extends object>(table: TableName, row: T): T {
  const cfg = TABLE_CONFIG[table];
  const r = { ...row } as Record<string, unknown>;
  for (const c of cfg.timeColumns) {
    const v = r[c];
    if (typeof v === 'string') r[c] = v.slice(0, 5);
  }
  for (const c of [...cfg.timestampColumns, 'deleted_at']) {
    const v = r[c];
    if (typeof v === 'string') { const t = Date.parse(v); if (!Number.isNaN(t)) r[c] = new Date(t).toISOString(); }
  }
  return r as T;
}
