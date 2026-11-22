/** Data export. Pure functions (tested) plus one small helper that triggers the browser download. */

export type ExportRow = Record<string, unknown>;

/** Spreadsheet apps run text starting with = + - @ as a formula. Prefix such cells so imported data stays data. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: ExportRow[], columns: string[]): string {
  const head = columns.join(',');
  const body = rows.map(r => columns.map(c => csvCell(r[c])).join(','));
  return [head, ...body].join('\r\n') + '\r\n';
}

/** Columns that are internal bookkeeping and are left out of CSV files. */
export const CSV_COLUMNS: Record<string, string[]> = {
  habits: ['name', 'description', 'category', 'frequency_type', 'weekdays', 'weekly_target', 'start_date', 'archived_at', 'created_at'],
  habit_completions: ['habit_id', 'local_date', 'status', 'value', 'note'],
  plans: ['title', 'notes', 'kind', 'plan_date', 'start_time', 'end_time', 'priority', 'category', 'status', 'completed_at', 'recurrence'],
  gratitude_entries: ['local_date', 'grateful_1', 'grateful_2', 'grateful_3', 'person', 'happy_moment', 'learned', 'achievement', 'free_text'],
  journal_entries: ['local_date', 'title', 'body', 'mood'],
  workout_sessions: ['local_date', 'title', 'day_key', 'duration_min', 'note', 'finished_at', 'log'],
  daily_checkins: ['local_date', 'morning_mood', 'morning_priority', 'morning_meaningful', 'morning_remember', 'evening_mood', 'evening_went_well', 'evening_improve', 'evening_tomorrow'],
};

export function buildJson(tables: Record<string, ExportRow[]>, meta: { exportedAt: string; app?: string }): string {
  return JSON.stringify({ app: meta.app ?? 'Daymark', exportedAt: meta.exportedAt, format: 1, tables }, null, 2);
}

export function download(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
