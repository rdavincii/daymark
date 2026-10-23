import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseRemote, isRowLike } from '@/data/remote';

/** A client whose every query resolves to the given response. */
const stub = (response: { data: unknown; error?: unknown; status?: number }) => {
  const q: Record<string, unknown> = {};
  const chain = new Proxy(q, { get: (_t, k) => (k === 'then' ? (res: (v: unknown) => void) => res({ error: null, status: 200, ...response }) : () => chain) });
  return { from: () => chain } as unknown as SupabaseClient;
};

describe('remote response guard', () => {
  it('recognises real rows only', () => {
    expect(isRowLike({ id: 'a', version: 1 })).toBe(true);
    expect(isRowLike([])).toBe(false);
    expect(isRowLike({})).toBe(false);
    expect(isRowLike(null)).toBe(false);
  });
  it('treats a malformed insert response as a retryable error, not as data', async () => {
    const r = await createSupabaseRemote(stub({ data: [] })).insert('habits', { id: 'x' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('transient');
  });
  it('treats a malformed pull response as a retryable error', async () => {
    const r = await createSupabaseRemote(stub({ data: '<html>captive portal</html>' })).pull('habits', null, 0, 10);
    expect(r.ok).toBe(false);
  });
  it('accepts a proper pull', async () => {
    const r = await createSupabaseRemote(stub({ data: [{ id: 'a', version: 1, updated_at: '2026-01-01T00:00:00Z' }] })).pull('habits', null, 0, 10);
    expect(r.ok).toBe(true);
  });
});
