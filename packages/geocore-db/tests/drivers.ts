import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import type { SqlDatabaseDriver, SqlParam } from "../src/adapters/sqlite-repository.js";

// node:sqlite ships with Node 22+; older runtimes skip the suites that need it.
type SqliteModule = typeof import("node:sqlite");
let sqlite: SqliteModule | undefined;
try {
  sqlite = createRequire(import.meta.url)("node:sqlite") as SqliteModule;
} catch {
  sqlite = undefined;
}

export const hasSqlite = sqlite !== undefined;

/** Driver over a new in-memory SQLite database, with transaction support. */
export function createSqliteDriver(): SqlDatabaseDriver {
  const db = new sqlite!.DatabaseSync(":memory:");
  const driver: SqlDatabaseDriver = {
    async exec(sql) {
      db.exec(sql);
    },
    async query<T>(sql: string, params: SqlParam[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
    async run(sql, params = []) {
      return { changes: Number(db.prepare(sql).run(...params).changes) };
    },
    async transaction(work) {
      db.exec("BEGIN");
      try {
        const result = await work(driver);
        db.exec("COMMIT");
        return result;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
  return driver;
}

type PgExecutor = Pick<PGlite, "exec" | "query">;

function pgOperations(db: PgExecutor): SqlDatabaseDriver {
  return {
    async exec(sql) {
      await db.exec(sql);
    },
    async query<T>(sql: string, params: SqlParam[] = []) {
      return (await db.query<T>(sql, params)).rows;
    },
    async run(sql, params = []) {
      return { changes: (await db.query(sql, params)).affectedRows ?? 0 };
    },
  };
}

/** Driver over PGlite (PostgreSQL compiled to WebAssembly), with transaction support. */
export function createPgliteDriver(db: PGlite = new PGlite()): SqlDatabaseDriver {
  return {
    ...pgOperations(db),
    transaction: (work) => db.transaction((tx) => work(pgOperations(tx))),
  };
}

/** The same driver without the optional `transaction` method, as existing callers wrote it. */
export function withoutTransaction(driver: SqlDatabaseDriver): SqlDatabaseDriver {
  return { exec: driver.exec, query: driver.query, run: driver.run };
}
