import type { TableName } from '@/types/db';
import type { AnyRow } from './merge';

/** One pending change to one record. Edits to the same record before it syncs are coalesced into one. */
export interface Mutation {
  key: string;                       // `${table}:${row_id}`
  table: TableName;
  row_id: string;
  op: 'insert' | 'update';
  /** insert: the whole record. update: only the fields that changed. */
  patch: AnyRow;
  /** The server record as it was when the edit began (null for inserts). Needed for the three-way merge. */
  base: AnyRow | null;
  /** Inserts only: the blank starting values of the new record. If the same record turns out to exist already, fields still at these values on the server count as untouched. */
  defaults?: AnyRow;
  seq: number;                       // order of first creation; children sync after parents
  rev: number;                       // bumped on every coalesced edit, to detect edits made while a push is in flight
  attempts: number;
  status: 'pending' | 'rejected';    // rejected = the server refused it permanently (validation); needs the user's attention
  error?: string;
  created_at: string;
}

/** A field that was changed differently on two devices. Both values are kept until the user chooses. */
export interface ConflictRecord {
  id: string;
  table: TableName;
  row_id: string;
  field: string;
  local: unknown;
  remote: unknown;
  created_at: string;
}

export interface Snapshot {
  rows: Partial<Record<TableName, AnyRow[]>>;
  mutations: Mutation[];
  conflicts: ConflictRecord[];
  meta: Record<string, string>;
}

export type StorageOp =
  | { type: 'putRow'; table: TableName; row: AnyRow }
  | { type: 'putMutation'; mutation: Mutation }
  | { type: 'deleteMutation'; key: string }
  | { type: 'putConflict'; conflict: ConflictRecord }
  | { type: 'deleteConflict'; id: string }
  | { type: 'setMeta'; key: string; value: string };

export interface Storage {
  load(): Promise<Snapshot>;
  /** All-or-nothing: either every op is saved or none is. */
  commit(ops: StorageOp[]): Promise<void>;
  getDraft(key: string): Promise<string | null>;
  putDraft(key: string, value: string): Promise<void>;
  deleteDraft(key: string): Promise<void>;
  /** Erase everything for this user on this device. */
  clear(): Promise<void>;
  close(): void;
}

// ---------------------------------------------------------------------------
// Remote (the cloud database)
// ---------------------------------------------------------------------------
export type RemoteErrorKind =
  | 'network'     // could not reach the server: we are offline
  | 'auth'        // session missing/expired
  | 'duplicate'   // unique/primary key violation: the record already exists
  | 'invalid'     // the server rejected the data (constraint/validation) - retrying won't help
  | 'forbidden'   // row-level security refused it
  | 'transient'   // 5xx / rate limit / timeout - try again later
  | 'unknown';

export interface RemoteError { kind: RemoteErrorKind; message: string; code?: string }
export type RemoteResult<T> = { ok: true; data: T } | { ok: false; error: RemoteError };

export interface Remote {
  insert(table: TableName, row: AnyRow): Promise<RemoteResult<AnyRow>>;
  /** Update only if the stored version still equals `baseVersion`. data is null when nothing matched. */
  update(table: TableName, id: string, patch: AnyRow, baseVersion: number): Promise<RemoteResult<AnyRow | null>>;
  fetchById(table: TableName, id: string): Promise<RemoteResult<AnyRow | null>>;
  /** Rows with updated_at >= since (all rows if null), oldest first. */
  pull(table: TableName, since: string | null, offset: number, limit: number): Promise<RemoteResult<AnyRow[]>>;
}
