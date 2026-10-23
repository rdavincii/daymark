/**
 * Supabase implementation of the Remote interface, plus error classification.
 * Only the public (publishable/anon) key is ever used here; Row Level Security in the
 * database decides what the signed-in user may touch.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TableName } from '@/types/db';
import type { AnyRow } from './merge';
import { normalizeRow } from './schema';
import type { Remote, RemoteError, RemoteResult } from './types';

interface PgErrorLike { message?: string; code?: string; status?: number; details?: string }

export function classifyError(err: unknown, status?: number): RemoteError {
  const e = (err ?? {}) as PgErrorLike;
  const message = e.message || (err instanceof Error ? err.message : String(err));
  const code = e.code || undefined;
  const st = status ?? e.status;

  // The browser could not reach the server at all (offline, DNS, captive portal, CORS, aborted).
  if (
    (err instanceof TypeError) ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out|aborted|offline/i.test(message) ||
    st === 0
  ) return { kind: 'network', message, code };

  if (code === '23505') return { kind: 'duplicate', message, code };
  if (code === '42501' || /row-level security/i.test(message)) {
    // 42501 is also what an expired/missing JWT can look like on some paths
    return st === 401 ? { kind: 'auth', message, code } : { kind: 'forbidden', message, code };
  }
  if (st === 401 || code === 'PGRST301' || code === 'PGRST303' || /jwt/i.test(message)) return { kind: 'auth', message, code };
  if (code && /^(22|23|42)/.test(code)) return { kind: 'invalid', message, code };   // data/integrity/syntax errors
  if (code === 'PGRST204' || code === 'PGRST116') return { kind: 'invalid', message, code };
  if ((st !== undefined && st >= 500) || st === 429 || st === 408 || /^5/.test(code ?? '')) return { kind: 'transient', message, code };
  return { kind: 'unknown', message, code };
}

/** A server row must look like a row. A proxy, captive portal or outage page can answer 200 with something else; never let that overwrite local data. */
export const isRowLike = (r: unknown): r is AnyRow =>
  !!r && typeof r === 'object' && !Array.isArray(r) && typeof (r as AnyRow).id === 'string' && Number.isFinite(Number((r as AnyRow).version));
const BAD_RESPONSE = { kind: 'transient', message: 'The server sent an unexpected response. Will retry.' } as const;

const fail = <T>(error: unknown, status?: number): RemoteResult<T> => ({ ok: false, error: classifyError(error, status) });

export function createSupabaseRemote(client: SupabaseClient): Remote {
  return {
    async insert(table: TableName, row: AnyRow) {
      try {
        const { data, error, status } = await client.from(table).insert(row).select().single();
        if (error) return fail(error, status);
        if (!isRowLike(data)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: normalizeRow(table, data) };
      } catch (e) { return fail(e); }
    },

    async update(table: TableName, id: string, patch: AnyRow, baseVersion: number) {
      try {
        const { data, error, status } = await client.from(table).update(patch).eq('id', id).eq('version', baseVersion).select();
        if (error) return fail(error, status);
        const row = (data as unknown[] | null)?.[0];
        if (row !== undefined && !isRowLike(row)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: row ? normalizeRow(table, row) : null };
      } catch (e) { return fail(e); }
    },

    async fetchById(table: TableName, id: string) {
      try {
        const { data, error, status } = await client.from(table).select('*').eq('id', id).maybeSingle();
        if (error) return fail(error, status);
        if (data && !isRowLike(data)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: data ? normalizeRow(table, data as AnyRow) : null };
      } catch (e) { return fail(e); }
    },

    async pull(table: TableName, since: string | null, offset: number, limit: number) {
      try {
        let q = client.from(table).select('*');
        if (since) q = q.gte('updated_at', since);
        const { data, error, status } = await q.order('updated_at', { ascending: true }).order('id', { ascending: true }).range(offset, offset + limit - 1);
        if (error) return fail(error, status);
        if (!Array.isArray(data) || !data.every(isRowLike)) return { ok: false, error: BAD_RESPONSE };
        return { ok: true, data: data.map(r => normalizeRow(table, r)) };
      } catch (e) { return fail(e); }
    },
  };
}
