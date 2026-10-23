/**
 * Three-way merge used when a local edit meets a record that changed on the server.
 *
 *   base    what the record looked like when the local edit began
 *   patch   the fields the local edit changed
 *   server  what the record looks like on the server now
 *
 * Per field:
 *   - the server did not change it since `base`   -> apply the local value
 *   - the server already has the same value       -> nothing to do
 *   - the server changed it to something else     -> CONFLICT. The server value stays for now
 *                                                    and the local value is kept in a conflict
 *                                                    record so the user can choose. Nothing is
 *                                                    silently discarded.
 *
 * Two deliberate exceptions:
 *   - Deleting wins: if the local edit deletes the record, it is applied as a whole.
 *   - Re-creating wins: a locally CREATED record that meets an existing tombstone brings
 *     the record back (losing a fresh entry would be worse than undoing an old delete).
 */
import { isServerManaged } from './schema';

export type AnyRow = Record<string, unknown>;
export interface FieldConflict { field: string; local: unknown; remote: unknown }
export interface MergeResult { apply: AnyRow; conflicts: FieldConflict[] }

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  const ka = Object.keys(a as AnyRow), kb = Object.keys(b as AnyRow);
  return ka.length === kb.length && ka.every(k => deepEqual((a as AnyRow)[k], (b as AnyRow)[k]));
}

export interface MergeOptions {
  /** The local change CREATED the record (it did not exist when we made it). `base` is then the creation defaults. */
  create?: boolean;
}

export function threeWayMerge(base: AnyRow | null, patch: AnyRow, server: AnyRow, opts: MergeOptions = {}): MergeResult {
  const fields = Object.keys(patch).filter(f => !isServerManaged(f));

  // delete wins
  if (patch.deleted_at) {
    const apply: AnyRow = {};
    for (const f of fields) if (!deepEqual(server[f], patch[f])) apply[f] = patch[f];
    return { apply, conflicts: [] };
  }

  // re-creating over a tombstone wins
  if (opts.create && server.deleted_at) {
    const apply: AnyRow = {};
    for (const f of fields) if (!deepEqual(server[f], patch[f])) apply[f] = patch[f];
    return { apply, conflicts: [] };
  }

  const apply: AnyRow = {};
  const conflicts: FieldConflict[] = [];
  for (const f of fields) {
    const local = patch[f], remote = server[f];
    if (deepEqual(local, remote)) continue;
    const remoteUnchanged = base !== null && deepEqual(remote, base[f]);
    if (remoteUnchanged) apply[f] = local;
    else conflicts.push({ field: f, local, remote });
  }
  return { apply, conflicts };
}
