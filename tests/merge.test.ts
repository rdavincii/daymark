import { describe, it, expect } from 'vitest';
import { threeWayMerge, deepEqual } from '@/data/merge';
import { normalizeRow } from '@/data/schema';

describe('threeWayMerge', () => {
  const base = { id: 'x', version: 1, title: 'Buy milk', notes: null, priority: 0, status: 'open' };

  it('applies a local change when the server did not touch that field', () => {
    const server = { ...base, version: 2, notes: 'oat milk' };            // other device changed notes
    const r = threeWayMerge(base, { title: 'Buy oat milk' }, server);      // we changed title
    expect(r.apply).toEqual({ title: 'Buy oat milk' });
    expect(r.conflicts).toEqual([]);
  });
  it('merges edits to different fields from two devices', () => {
    const server = { ...base, version: 2, priority: 3 };
    const r = threeWayMerge(base, { notes: 'semi-skimmed', status: 'done' }, server);
    expect(r.apply).toEqual({ notes: 'semi-skimmed', status: 'done' });
    expect(r.conflicts).toEqual([]);
  });
  it('reports a conflict (and keeps both values) when both sides changed the same field differently', () => {
    const server = { ...base, version: 2, title: 'Buy almond milk' };
    const r = threeWayMerge(base, { title: 'Buy oat milk' }, server);
    expect(r.apply).toEqual({});
    expect(r.conflicts).toEqual([{ field: 'title', local: 'Buy oat milk', remote: 'Buy almond milk' }]);
  });
  it('is not a conflict when both sides made the same change', () => {
    const server = { ...base, version: 2, status: 'done' };
    expect(threeWayMerge(base, { status: 'done' }, server)).toEqual({ apply: {}, conflicts: [] });
  });
  it('a local delete wins over a remote edit, and is applied whole', () => {
    const server = { ...base, version: 2, title: 'Edited elsewhere' };
    const r = threeWayMerge(base, { deleted_at: '2026-10-22T10:00:00.000Z', title: 'deleted', notes: null }, server);
    expect(r.conflicts).toEqual([]);
    expect(r.apply).toMatchObject({ deleted_at: '2026-10-22T10:00:00.000Z', title: 'deleted' });
  });
  it('creating a record over a tombstone restores it with the new content', () => {
    const tomb = { id: 'c', version: 3, status: 'done', value: null, deleted_at: '2026-10-21T00:00:00.000Z' };
    const r = threeWayMerge(null, { status: 'done', value: 5, deleted_at: null }, tomb, { create: true });
    expect(r.conflicts).toEqual([]);
    expect(r.apply).toEqual({ value: 5, deleted_at: null });
  });
  it('creating a record that already exists with identical content is a no-op', () => {
    const server = { id: 'c', version: 1, status: 'done', value: null, deleted_at: null };
    expect(threeWayMerge(null, { status: 'done', value: null, deleted_at: null }, server, { create: true })).toEqual({ apply: {}, conflicts: [] });
  });
  it('creating a record that already exists with different content is a conflict', () => {
    const server = { id: 'g', version: 2, grateful_1: 'Coffee', deleted_at: null };
    const r = threeWayMerge(null, { grateful_1: 'Sunshine' }, server, { create: true });
    expect(r.conflicts).toEqual([{ field: 'grateful_1', local: 'Sunshine', remote: 'Coffee' }]);
  });
  it('creation defaults act as the base: fields the other device left blank are merged in, not flagged', () => {
    const defaults = { grateful_1: null, grateful_2: null, deleted_at: null };
    const server = { id: 'g', version: 2, grateful_1: 'Coffee', grateful_2: null, deleted_at: null };
    const r = threeWayMerge(defaults, { grateful_1: 'Sunshine', grateful_2: 'Family' }, server, { create: true });
    expect(r.apply).toEqual({ grateful_2: 'Family' });
    expect(r.conflicts).toEqual([{ field: 'grateful_1', local: 'Sunshine', remote: 'Coffee' }]);
  });
  it('ignores server-managed columns', () => {
    const r = threeWayMerge(base, { version: 99, updated_at: 'x', title: 'New' }, { ...base, version: 2 });
    expect(r.apply).toEqual({ title: 'New' });
  });
  it('compares arrays and objects by value', () => {
    expect(deepEqual([1, 2], [1, 2])).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual({ a: { b: 1 } }, { a: { b: 1 } })).toBe(true);
    expect(deepEqual(null, undefined)).toBe(false);
    const r = threeWayMerge({ weekdays: [1, 2] }, { weekdays: [1, 2, 3] }, { weekdays: [1, 2] });
    expect(r.apply).toEqual({ weekdays: [1, 2, 3] });
  });
});

describe('row normalisation', () => {
  it('normalises time and timestamp columns from the API', () => {
    expect(normalizeRow('plans', { start_time: '10:00:00', end_time: null, completed_at: '2026-10-22T10:00:00.123456+00:00' }))
      .toEqual({ start_time: '10:00', end_time: null, completed_at: '2026-10-22T10:00:00.123Z' });
  });
});
