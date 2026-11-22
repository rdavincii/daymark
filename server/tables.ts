/**
 * Server-side rules for every synced table. This is the Cloudflare D1 replacement for the
 * old Postgres CHECK constraints, defaults, wipe triggers and unique keys. The browser is
 * never trusted: every insert and patch is validated here before it reaches the database.
 */

export type TableName =
  | 'profiles' | 'habits' | 'habit_completions' | 'plans' | 'gratitude_entries'
  | 'journal_entries' | 'daily_checkins' | 'xp_events' | 'achievements'
  | 'workout_routines' | 'workout_sessions';

type Base = { nullable?: boolean; default?: unknown | (() => unknown) };
export type Col =
  | (Base & { t: 'text'; min?: number; max?: number; oneOf?: readonly string[]; pattern?: RegExp })
  | (Base & { t: 'int'; min?: number; max?: number; oneOf?: readonly number[] })
  | (Base & { t: 'num'; gt?: number; ge?: number; max?: number })
  | (Base & { t: 'bool' })
  | (Base & { t: 'date' })
  | (Base & { t: 'time' })
  | (Base & { t: 'ts' })
  | (Base & { t: 'uuid' })
  | (Base & { t: 'intArray'; allowed: readonly number[] })
  | (Base & { t: 'json'; maxBytes: number });

export interface TableSpec {
  cols: Record<string, Col>;
  /** Cross-field rules (Postgres table constraints). Return an error message or null. */
  checks?: (row: Record<string, unknown>) => string | null;
  /** Unique-per-user natural key, so two offline devices can't create duplicates. */
  naturalKey?: (row: Record<string, unknown>) => string;
  /** Private columns cleared when the record is deleted (tombstoned). */
  wipe: Record<string, unknown>;
  appendOnly: boolean;
  hasUserId: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);
const INT32 = { min: -2147483648, max: 2147483647 };
const deleted: Col = { t: 'ts', nullable: true, default: null };
const text = (max: number, extra: Partial<Col> = {}): Col => ({ t: 'text', max, nullable: true, default: null, ...extra } as Col);
const mood: Col = { t: 'int', min: 1, max: 5, nullable: true, default: null };
const tsNull: Col = { t: 'ts', nullable: true, default: null };
const timeNull: Col = { t: 'time', nullable: true, default: null };

export const TABLES: Record<TableName, TableSpec> = {
  profiles: {
    hasUserId: false, appendOnly: false, wipe: {},
    cols: {
      display_name: { t: 'text', min: 1, max: 60, default: 'Friend' },
      tz_mode: { t: 'text', oneOf: ['auto', 'fixed'], default: 'auto' },
      timezone: { t: 'text', min: 1, max: 64, default: 'UTC' },
      week_start: { t: 'int', oneOf: [0, 1, 6], default: 1 },
      theme: { t: 'text', oneOf: ['light', 'dark', 'system'], default: 'system' },
      date_format: { t: 'text', oneOf: ['auto', 'dmy', 'mdy', 'ymd'], default: 'auto' },
      time_format: { t: 'text', oneOf: ['auto', '12h', '24h'], default: 'auto' },
      gamification_enabled: { t: 'bool', default: true },
      weekly_goal_days: { t: 'int', min: 1, max: 7, default: 5 },
      reminders: { t: 'json', maxBytes: 4096, default: () => ({}) },
      prompts: { t: 'json', maxBytes: 8192, default: () => ({}) },
      onboarding: { t: 'json', maxBytes: 2048, default: () => ({}) },
      deleted_at: deleted,
    },
  },

  habits: {
    hasUserId: true, appendOnly: false,
    wipe: { name: 'deleted', description: null, target_unit: null, reminder_time: null },
    cols: {
      name: { t: 'text', min: 1, max: 80 },
      description: text(500),
      category: { t: 'text', oneOf: ['health', 'fitness', 'learning', 'productivity', 'personal', 'mindfulness', 'finance', 'relationships', 'custom'], default: 'custom' },
      icon: { t: 'text', min: 1, max: 40, default: 'sparkles' },
      color: text(7, { pattern: /^#[0-9a-fA-F]{6}$/ }),
      frequency_type: { t: 'text', oneOf: ['daily', 'weekdays', 'weekly_target'], default: 'daily' },
      weekdays: { t: 'intArray', allowed: [0, 1, 2, 3, 4, 5, 6], default: () => [] },
      weekly_target: { t: 'int', min: 1, max: 7, nullable: true, default: null },
      target_value: { t: 'num', gt: 0, max: 99999999.99, nullable: true, default: null },
      target_unit: text(20),
      reminder_time: timeNull,
      start_date: { t: 'date', default: today },
      archived_at: tsNull,
      sort_order: { t: 'int', ...INT32, default: 0 },
      deleted_at: deleted,
    },
    checks: r => {
      if (r.frequency_type === 'weekdays' && (r.weekdays as unknown[]).length === 0) return 'habits_weekdays_required';
      if (r.frequency_type === 'weekly_target' && r.weekly_target === null) return 'habits_weekly_target_required';
      if (r.target_unit !== null && r.target_value === null) return 'habits_unit_needs_target';
      return null;
    },
  },

  habit_completions: {
    hasUserId: true, appendOnly: false, wipe: { note: null, value: null },
    cols: {
      habit_id: { t: 'uuid' },
      local_date: { t: 'date' },
      status: { t: 'text', oneOf: ['done', 'skipped', 'progress'], default: 'done' },
      value: { t: 'num', ge: 0, max: 9999999999.99, nullable: true, default: null },
      note: text(500),
      deleted_at: deleted,
    },
    naturalKey: r => `${r.habit_id}|${r.local_date}`,
  },

  plans: {
    hasUserId: true, appendOnly: false, wipe: { title: 'deleted', notes: null, category: null },
    cols: {
      title: { t: 'text', min: 1, max: 200 },
      notes: text(5000),
      kind: { t: 'text', oneOf: ['task', 'appointment', 'event', 'goal', 'deadline', 'note', 'reminder'], default: 'task' },
      plan_date: { t: 'date' },
      all_day: { t: 'bool', default: false },
      start_time: timeNull,
      end_time: timeNull,
      priority: { t: 'int', min: 0, max: 3, default: 0 },
      category: text(40),
      status: { t: 'text', oneOf: ['open', 'done'], default: 'open' },
      completed_at: tsNull,
      recurrence: text(20, { oneOf: ['daily', 'weekdays', 'weekly', 'monthly'] }),
      recurrence_until: { t: 'date', nullable: true, default: null },
      series_id: { t: 'uuid', nullable: true, default: null },
      deleted_at: deleted,
    },
    checks: r => {
      if (r.start_time !== null && r.end_time !== null && String(r.end_time) < String(r.start_time)) return 'plans_time_order';
      if (r.all_day === true && (r.start_time !== null || r.end_time !== null)) return 'plans_allday_notime';
      if (r.end_time !== null && r.start_time === null) return 'plans_end_needs_start';
      return null;
    },
  },

  gratitude_entries: {
    hasUserId: true, appendOnly: false,
    wipe: { grateful_1: null, grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null },
    cols: {
      local_date: { t: 'date' },
      grateful_1: text(1000), grateful_2: text(1000), grateful_3: text(1000),
      person: text(1000), happy_moment: text(1000), learned: text(1000), achievement: text(1000),
      free_text: text(5000),
      deleted_at: deleted,
    },
    naturalKey: r => String(r.local_date),
  },

  journal_entries: {
    hasUserId: true, appendOnly: false, wipe: { title: '', body: '', mood: null },
    cols: {
      local_date: { t: 'date' },
      title: { t: 'text', max: 200, default: '' },
      body: { t: 'text', max: 20000, default: '' },
      mood,
      deleted_at: deleted,
    },
  },

  daily_checkins: {
    hasUserId: true, appendOnly: false,
    wipe: {
      morning_mood: null, morning_priority: null, morning_meaningful: null, morning_remember: null, morning_completed_at: null,
      evening_mood: null, evening_went_well: null, evening_improve: null, evening_tomorrow: null, evening_completed_at: null,
    },
    cols: {
      local_date: { t: 'date' },
      morning_mood: mood,
      morning_priority: text(500),
      morning_meaningful: text(1000),
      morning_remember: text(1000),
      morning_completed_at: tsNull,
      evening_mood: mood,
      evening_went_well: text(2000),
      evening_improve: text(2000),
      evening_tomorrow: text(500),
      evening_completed_at: tsNull,
      deleted_at: deleted,
    },
    naturalKey: r => String(r.local_date),
  },

  // A training split: the days of the rotation and the exercises planned on each.
  // days = { days: [{ key, name, muscles: MuscleId[], exercises: string[] }] } (shape is read defensively by the app)
  workout_routines: {
    hasUserId: true, appendOnly: false, wipe: { name: 'deleted', days: {} },
    cols: {
      name: { t: 'text', min: 1, max: 60 },
      active: { t: 'bool', default: false },
      days: { t: 'json', maxBytes: 16384, default: () => ({}) },
      deleted_at: deleted,
    },
  },

  // One workout. log = { exercises: [{ ex, name?, primary?, secondary?, sets: [{ reps, kg }] }] }
  workout_sessions: {
    hasUserId: true, appendOnly: false, wipe: { title: 'deleted', note: null, log: {} },
    cols: {
      local_date: { t: 'date' },
      title: { t: 'text', min: 1, max: 80 },
      routine_id: { t: 'uuid', nullable: true, default: null },
      day_key: text(40),
      log: { t: 'json', maxBytes: 65536, default: () => ({}) },
      note: text(1000),
      duration_min: { t: 'int', min: 0, max: 1440, nullable: true, default: null },
      finished_at: tsNull,
      deleted_at: deleted,
    },
  },

  xp_events: {
    hasUserId: true, appendOnly: true, wipe: {},
    cols: {
      event_key: { t: 'text', min: 1, max: 200 },
      kind: { t: 'text', oneOf: ['habit', 'gratitude', 'journal', 'checkin_morning', 'checkin_evening', 'plan', 'weekly_goal', 'milestone', 'workout'] },
      xp: { t: 'int', min: 0, max: 100 },
      local_date: { t: 'date' },
    },
    naturalKey: r => String(r.event_key),
  },

  achievements: {
    hasUserId: true, appendOnly: true, wipe: {},
    cols: {
      key: { t: 'text', min: 1, max: 80 },
      earned_on: { t: 'date' },
    },
    naturalKey: r => String(r.key),
  },
};

export const isTable = (t: string): t is TableName => Object.prototype.hasOwnProperty.call(TABLES, t);

/** Columns the server owns. Clients may send them; they are ignored (as the old triggers did). */
export const SERVER_MANAGED = new Set(['id', 'user_id', 'created_at', 'updated_at', 'version']);

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?$/;

export class ValidationError extends Error {
  constructor(message: string, public code: string) { super(message); }
}

const chars = (s: string) => [...s].length;

function validDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}

/** Validate and normalise one value. Throws ValidationError. */
export function checkValue(table: string, name: string, col: Col, v: unknown): unknown {
  const bad = (why: string, code = '23514') => new ValidationError(`${table}.${name}: ${why}`, code);
  if (v === null) {
    if (col.nullable) return null;
    throw bad('may not be empty', '23502');
  }
  switch (col.t) {
    case 'text': {
      if (typeof v !== 'string') throw bad('must be text', '22P02');
      const n = chars(v);
      if (col.min !== undefined && n < col.min) throw bad('too short');
      if (col.max !== undefined && n > col.max) throw bad('too long');
      if (col.oneOf && !col.oneOf.includes(v)) throw bad('not an allowed value');
      if (col.pattern && !col.pattern.test(v)) throw bad('wrong format');
      return v;
    }
    case 'int': {
      if (typeof v !== 'number' || !Number.isInteger(v)) throw bad('must be a whole number', '22P02');
      if (col.min !== undefined && v < col.min) throw bad('too small');
      if (col.max !== undefined && v > col.max) throw bad('too large');
      if (col.oneOf && !col.oneOf.includes(v)) throw bad('not an allowed value');
      return v;
    }
    case 'num': {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) throw bad('must be a number', '22P02');
      const r = Math.round(n * 100) / 100;
      if (col.gt !== undefined && !(r > col.gt)) throw bad('too small');
      if (col.ge !== undefined && !(r >= col.ge)) throw bad('too small');
      if (col.max !== undefined && r > col.max) throw bad('too large', '22003');
      return r;
    }
    case 'bool':
      if (typeof v !== 'boolean') throw bad('must be true or false', '22P02');
      return v;
    case 'date':
      if (typeof v !== 'string' || !validDate(v)) throw bad('must be a YYYY-MM-DD date', '22007');
      return v;
    case 'time': {
      const m = typeof v === 'string' ? TIME_RE.exec(v) : null;
      if (!m) throw bad('must be a HH:MM time', '22007');
      return `${m[1]}:${m[2]}`;
    }
    case 'ts': {
      const t = typeof v === 'string' ? Date.parse(v) : NaN;
      if (Number.isNaN(t)) throw bad('must be a timestamp', '22007');
      return new Date(t).toISOString();
    }
    case 'uuid':
      if (typeof v !== 'string' || !UUID_RE.test(v)) throw bad('must be a UUID', '22P02');
      return v.toLowerCase();
    case 'intArray':
      if (!Array.isArray(v) || v.length > 64 || !v.every(x => Number.isInteger(x) && col.allowed.includes(x))) throw bad('not an allowed list');
      return [...v];
    case 'json': {
      if (typeof v !== 'object' || Array.isArray(v)) throw bad('must be an object', '22P02');
      if (new TextEncoder().encode(JSON.stringify(v)).length >= col.maxBytes) throw bad('too large');
      return v;
    }
  }
}

const defaultOf = (col: Col) => (typeof col.default === 'function' ? (col.default as () => unknown)() : col.default);

/** Build a complete, valid record from an insert payload. */
export function buildInsert(table: TableName, input: Record<string, unknown>): Record<string, unknown> {
  const spec = TABLES[table];
  for (const k of Object.keys(input)) {
    if (!SERVER_MANAGED.has(k) && !(k in spec.cols)) throw new ValidationError(`${table}.${k}: unknown column`, 'PGRST204');
  }
  const row: Record<string, unknown> = {};
  for (const [name, col] of Object.entries(spec.cols)) {
    const v = input[name];
    if (v === undefined) {
      if (col.default === undefined) throw new ValidationError(`${table}.${name}: required`, '23502');
      row[name] = defaultOf(col);
    } else row[name] = checkValue(table, name, col, v);
  }
  return finish(table, row);
}

/** Apply a validated patch onto the current record. */
export function applyPatch(table: TableName, current: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const spec = TABLES[table];
  const row = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (SERVER_MANAGED.has(k)) continue;               // ownership/version can never be changed by a client
    const col = spec.cols[k];
    if (!col) throw new ValidationError(`${table}.${k}: unknown column`, 'PGRST204');
    if (v === undefined) continue;
    row[k] = checkValue(table, k, col, v);
  }
  return finish(table, row);
}

function finish(table: TableName, row: Record<string, unknown>) {
  const spec = TABLES[table];
  if (row.deleted_at) Object.assign(row, spec.wipe);  // deleting wipes private text (was a DB trigger)
  const err = spec.checks?.(row);
  if (err) throw new ValidationError(`${table}: ${err}`, '23514');
  return row;
}
