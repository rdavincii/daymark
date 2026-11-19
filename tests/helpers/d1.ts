/**
 * A Cloudflare D1 stand-in backed by Node's built-in SQLite (the same engine D1 runs), with
 * the real migration applied. Lets the API be tested end-to-end without any cloud services.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { D1Database, D1PreparedStatement, D1Result } from '../../server/d1';

export function createTestD1(): D1Database & { raw: DatabaseSync } {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations/0001_init.sql', 'utf8'));
  const norm = (v: unknown): SQLInputValue =>
    v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v as SQLInputValue);

  class Stmt implements D1PreparedStatement {
    constructor(readonly sql: string, readonly params: SQLInputValue[] = []) {}
    bind(...values: unknown[]) { return new Stmt(this.sql, values.map(norm)); }
    async first<T>() { return ((db.prepare(this.sql).get(...this.params) as T | undefined) ?? null); }
    async all<T>(): Promise<D1Result<T>> {
      return { results: db.prepare(this.sql).all(...this.params) as T[], success: true, meta: {} };
    }
    async run<T>(): Promise<D1Result<T>> {
      const r = db.prepare(this.sql).run(...this.params);
      return { results: [], success: true, meta: { changes: Number(r.changes) } };
    }
  }

  return {
    raw: db,
    prepare: (sql: string) => new Stmt(sql),
    async batch<T>(statements: D1PreparedStatement[]) {
      db.exec('BEGIN');
      try {
        const out: D1Result<T>[] = [];
        for (const s of statements) out.push(await (s as Stmt).run<T>());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
