// A real DuckDB (the Node build of @duckdb/duckdb-wasm, already a dependency) for running the
// SQL that src/match/sql.ts builds. Not a test file itself.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const blocking = require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
const DIST = dirname(blocking);
const duckdb = require(blocking);

export type Row = Record<string, unknown>;
export interface Db {
  run(sql: string): void;
  rows(sql: string): Row[];
}

export async function openDb(): Promise<Db> {
  const bundles = {
    mvp: { mainModule: join(DIST, 'duckdb-mvp.wasm'), mainWorker: join(DIST, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: join(DIST, 'duckdb-eh.wasm'), mainWorker: join(DIST, 'duckdb-node-eh.worker.cjs') },
  };
  const db = await duckdb.createDuckDB(bundles, new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), duckdb.NODE_RUNTIME);
  await db.instantiate();
  const conn = db.connect();
  const plain = (v: unknown) => (typeof v === 'bigint' ? Number(v) : v);
  return {
    run: (sql) => void conn.query(sql),
    rows: (sql) =>
      conn.query(sql).toArray().map((r: { toJSON(): Row }) =>
        Object.fromEntries(Object.entries(r.toJSON()).map(([k, v]) => [k, plain(v)])),
      ),
  };
}
