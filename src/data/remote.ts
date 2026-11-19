/**
 * HTTP implementation of the Remote interface (the Daymark API on Cloudflare), plus error
 * classification. The server scopes every query to the signed-in user, so the browser can
 * only ever read or change its own records.
 */
import type { TableName } from '@/types/db';
import { api, ApiError } from '@/lib/api';
import type { AnyRow } from './merge';
import { normalizeRow } from './schema';
import type { Remote, RemoteError, RemoteResult } from './types';

interface ErrorLike { message?: string; code?: string; status?: number }

export function classifyError(err: unknown, status?: number): RemoteError {
  const e = (err ?? {}) as ErrorLike;
  const message = e.message || (err instanceof Error ? err.message : String(err));
  const code = e.code || undefined;
  const st = status ?? e.status;

  // The browser could not reach the server at all (offline, DNS, captive portal, aborted).
  if (
    (err instanceof TypeError) ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out|aborted|offline/i.test(message) ||
    st === 0
  ) return { kind: 'network', message, code };

  if (code === '23505' || code === 'email_taken') return { kind: 'duplicate', message, code };
  if (code === '42501' || /row-level security/i.test(message)) {
    return st === 401 ? { kind: 'auth', message, code } : { kind: 'forbidden', message, code };
  }
  if (st === 401 || code === 'PGRST301' || code === 'PGRST303' || /jwt/i.test(message)) return { kind: 'auth', message, code };
  if (code && /^(22|23|42)/.test(code)) return { kind: 'invalid', message, code };   // data/integrity errors
  if (code === 'PGRST204' || code === 'PGRST116') return { kind: 'invalid', message, code };
  if ((st !== undefined && st >= 500) || st === 429 || st === 408 || /^5/.test(code ?? '')) return { kind: 'transient', message, code };
  return { kind: 'unknown', message, code };
}

/** A server row must look like a row. A proxy, captive portal or outage page can answer 200 with something else; never let that overwrite local data. */
export const isRowLike = (r: unknown): r is AnyRow =>
  !!r && typeof r === 'object' && !Array.isArray(r) && typeof (r as AnyRow).id === 'string' && Number.isFinite(Number((r as AnyRow).version));
const BAD_RESPONSE = { kind: 'transient', message: 'The server sent an unexpected response. Will retry.' } as const;

function fail<T>(error: unknown): RemoteResult<T> {
  if (error instanceof ApiError && error.code === 'bad_response') return { ok: false, error: BAD_RESPONSE };
  return { ok: false, error: classifyError(error, error instanceof ApiError ? error.status : undefined) };
}

const enc = encodeURIComponent;

export function createHttpRemote(base = '/api/data'): Remote {
  return {
    async insert(table: TableName, row: AnyRow) {
      try {
        const { body } = await api<unknown>(`${base}/${table}`, { method: 'POST', body: row });
        if (!isRowLike(body)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: normalizeRow(table, body) };
      } catch (e) { return fail(e); }
    },

    async update(table: TableName, id: string, patch: AnyRow, baseVersion: number) {
      try {
        const { body } = await api<{ row?: unknown }>(`${base}/${table}/${enc(id)}`, { method: 'PATCH', body: { patch, baseVersion } });
        if (!body || typeof body !== 'object' || !('row' in body)) return { ok: false, error: BAD_RESPONSE };
        const row = body.row;
        if (row !== null && !isRowLike(row)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: row ? normalizeRow(table, row) : null };
      } catch (e) { return fail(e); }
    },

    async fetchById(table: TableName, id: string) {
      try {
        const { body } = await api<{ row?: unknown }>(`${base}/${table}/${enc(id)}`);
        if (!body || typeof body !== 'object' || !('row' in body)) return { ok: false, error: BAD_RESPONSE };
        const row = body.row;
        if (row !== null && !isRowLike(row)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: row ? normalizeRow(table, row) : null };
      } catch (e) { return fail(e); }
    },

    async pull(table: TableName, since: string | null, offset: number, limit: number) {
      try {
        const qs = new URLSearchParams({ offset: String(offset), limit: String(limit) });
        if (since) qs.set('since', since);
        const { body } = await api<{ rows?: unknown }>(`${base}/${table}?${qs}`);
        const rows = body?.rows;
        if (!Array.isArray(rows) || !rows.every(isRowLike)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: rows.map(r => normalizeRow(table, r)) };
      } catch (e) { return fail(e); }
    },
  };
}
