/**
 * Import a Daymark JSON export (Settings -> Export -> JSON) into the signed-in account.
 *
 * Pure planning step (tested) - it does not touch the engine. Several record ids are derived
 * from the owner's user id (see `stableId`), so ids from an export made by another account
 * (e.g. the old Supabase account) are rewritten for the new owner. Otherwise later edits for the
 * same habit/day would get a different id and clash with the imported record on the server.
 * Random ids are rewritten too (deterministically), so importing the same file twice is harmless
 * and two accounts can never claim the same id.
 */
import type { TableName } from '@/types/db';
import { TABLES, buildInsert, ValidationError } from '../../server/tables';
import { stableId } from './uuid';
import { normalizeRow } from '@/data/schema';

export interface ImportItem {
  table: TableName;
  id: string;
  /** Imported field values (only known columns, validated). */
  fields: Record<string, unknown>;
  /** Blank starting values for a new record (column defaults), used by the three-way merge. */
  defaults: Record<string, unknown>;
}

export interface ImportPlan {
  /** Records to write, parents before children. Excludes the profile. */
  items: ImportItem[];
  /** Profile settings to apply to the current profile, or null. */
  profile: Record<string, unknown> | null;
  /** Records per table that will be written. */
  counts: Partial<Record<TableName, number>>;
  /** Records left out (deleted, invalid or orphaned). */
  skipped: number;
  exportedAt: string | null;
}

export class ImportError extends Error {}

/** Order matters: habits before their completions. */
const ORDER: TableName[] = ['habits', 'habit_completions', 'plans', 'gratitude_entries', 'journal_entries', 'daily_checkins', 'workout_routines', 'workout_sessions', 'xp_events', 'achievements'];
const PROFILE_FIELDS = ['display_name', 'tz_mode', 'timezone', 'week_start', 'theme', 'date_format', 'time_format', 'gamification_enabled', 'weekly_goal_days', 'reminders', 'prompts', 'onboarding'];

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Parse the text of an export file. Throws ImportError with a readable message. */
export function parseExport(text: string): { tables: Partial<Record<TableName, Row[]>>; exportedAt: string | null } {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new ImportError('This file is not valid JSON.'); }
  const tables = (data as { tables?: unknown } | null)?.tables;
  if (!tables || typeof tables !== 'object' || Array.isArray(tables)) throw new ImportError('This is not a Daymark export (no "tables" found).');
  const out: Partial<Record<TableName, Row[]>> = {};
  for (const [name, rows] of Object.entries(tables as Record<string, unknown>)) {
    if (!(name in TABLES) || !Array.isArray(rows)) continue;
    out[name as TableName] = rows.filter((r): r is Row => !!r && typeof r === 'object' && !Array.isArray(r));
  }
  if (Object.keys(out).length === 0) throw new ImportError('The file does not contain any Daymark data.');
  const exportedAt = str((data as { exportedAt?: unknown }).exportedAt);
  return { tables: out, exportedAt };
}

function defaultsFor(table: TableName, fields: Row): Row {
  const d: Row = {};
  for (const [name, col] of Object.entries(TABLES[table].cols)) {
    if (col.default === undefined) d[name] = fields[name];
    else d[name] = typeof col.default === 'function' ? (col.default as () => unknown)() : col.default;
  }
  return d;
}

/** Keep known columns, normalise and validate. Returns null when the row is not valid. */
function clean(table: TableName, row: Row): Row | null {
  const spec = TABLES[table];
  const picked: Row = {};
  for (const k of Object.keys(spec.cols)) if (row[k] !== undefined) picked[k] = row[k];
  try {
    const full = buildInsert(table, normalizeRow(table, picked));
    const out: Row = {};
    for (const k of Object.keys(picked)) out[k] = full[k];
    return out;
  } catch (e) {
    if (e instanceof ValidationError) return null;
    throw e;
  }
}

export function planImport(text: string, userId: string): ImportPlan {
  const { tables, exportedAt } = parseExport(text);
  const items: ImportItem[] = [];
  const counts: Partial<Record<TableName, number>> = {};
  let skipped = 0;

  const imported = (table: string, oldId: string) => stableId(userId, 'import', table, oldId);
  const oldUserOf = (r: Row) => str(r.user_id);

  // --- id maps for records other rows refer to ---------------------------------
  const habitMap = new Map<string, string>();
  for (const r of tables.habits ?? []) { const id = str(r.id); if (id) habitMap.set(id, imported('habits', id)); }
  const mapHabit = (old: string) => habitMap.get(old) ?? imported('habits', old);

  const mapSeries = (old: string) => imported('plans', old);
  const planMap = new Map<string, string>();
  for (const r of tables.plans ?? []) {
    const id = str(r.id); if (!id) continue;
    const series = str(r.series_id), date = str(r.plan_date), oldUid = oldUserOf(r);
    // A follow-up occurrence of a repeating task: keep it findable by setPlanDone for the new owner.
    if (series && date && oldUid && id === stableId(oldUid, 'plan-next', series, date)) planMap.set(id, stableId(userId, 'plan-next', mapSeries(series), date));
    else planMap.set(id, imported('plans', id));
  }
  const mapPlan = (old: string) => planMap.get(old) ?? imported('plans', old);

  const routineMap = new Map<string, string>();
  for (const r of tables.workout_routines ?? []) { const id = str(r.id); if (id) routineMap.set(id, imported('workout_routines', id)); }
  const sessionMap = (old: string) => imported('workout_sessions', old);

  const add = (table: TableName, id: string, fields: Row) => {
    items.push({ table, id, fields, defaults: defaultsFor(table, fields) });
    counts[table] = (counts[table] ?? 0) + 1;
  };
  const seen = new Set<string>();

  for (const table of ORDER) {
    for (const raw of tables[table] ?? []) {
      if (raw.deleted_at) { skipped++; continue; }
      const oldId = str(raw.id);
      const row: Row = { ...raw };
      let id: string | null = null;

      switch (table) {
        case 'habits': id = oldId && mapHabit(oldId); break;
        case 'journal_entries': id = oldId && imported(table, oldId); break;
        case 'workout_routines': id = (oldId && routineMap.get(oldId)) || null; break;
        case 'workout_sessions': {
          id = oldId && sessionMap(oldId);
          const rid = str(row.routine_id);
          row.routine_id = rid ? routineMap.get(rid) ?? null : null;   // a routine that is not in the file is simply unlinked
          break;
        }
        case 'plans':
          id = oldId && mapPlan(oldId);
          if (str(row.series_id)) row.series_id = mapSeries(row.series_id as string);
          break;
        case 'habit_completions': {
          const h = str(row.habit_id), d = str(row.local_date);
          if (!h || !d || !habitMap.has(h)) break;            // its habit is not in the file
          row.habit_id = mapHabit(h);
          id = stableId(userId, 'completion', row.habit_id as string, d);
          break;
        }
        case 'gratitude_entries': { const d = str(row.local_date); id = d && stableId(userId, 'gratitude', d); break; }
        case 'daily_checkins': { const d = str(row.local_date); id = d && stableId(userId, 'checkin', d); break; }
        case 'xp_events': {
          let key = str(row.event_key); if (!key) break;
          const hm = /^habit:([^:]+):(.+)$/.exec(key);
          const pm = /^plan:(.+)$/.exec(key);
          const wm = /^workout:(.+)$/.exec(key);
          if (hm) key = `habit:${mapHabit(hm[1]!)}:${hm[2]}`;
          else if (pm) key = `plan:${mapPlan(pm[1]!)}`;
          else if (wm) key = `workout:${sessionMap(wm[1]!)}`;
          row.event_key = key;
          id = stableId(userId, 'xp', key);
          break;
        }
        case 'achievements': { const k = str(row.key); id = k && stableId(userId, 'achievement', k); break; }
        default: break;
      }

      const fields = id ? clean(table, row) : null;
      if (!id || !fields || seen.has(`${table}:${id}`)) { skipped++; continue; }
      seen.add(`${table}:${id}`);
      add(table, id, fields);
    }
  }

  // --- profile -----------------------------------------------------------------
  let profile: Row | null = null;
  const p = (tables.profiles ?? []).find(r => !r.deleted_at);
  if (p) {
    const picked: Row = {};
    for (const k of PROFILE_FIELDS) if (p[k] !== undefined) picked[k] = p[k];
    const c = clean('profiles', picked);
    if (c && Object.keys(c).length) profile = c;
  }

  return { items, profile, counts, skipped, exportedAt };
}

export const IMPORT_LABELS: Record<TableName, string> = {
  profiles: 'settings', habits: 'habits', habit_completions: 'habit check-ins', plans: 'plans',
  gratitude_entries: 'gratitude entries', journal_entries: 'journal entries', daily_checkins: 'daily check-ins',
  xp_events: 'XP events', achievements: 'achievements', workout_routines: 'workout routines', workout_sessions: 'workouts',
};
