// Runs the detective on file text in Node: the page's own reader and rules, with the Node build of
// the same DuckDB. Used by the acceptance tests and by changes/0014-detective/eval. Not a test itself.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { investigateFile, rawSql, type FileCase, type Sql } from '../../../src/detective/investigate';
import { readTable } from '../../../src/detective/read';
import { readNotes } from '../../../src/detective/words';

const require = createRequire(import.meta.url);
const blocking = require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
const DIST = dirname(blocking);
const duckdb = require(blocking);

export interface Bench {
  sql: Sql;
  /** Reads and investigates one file, as the page does. */
  add(path: string, text: string): Promise<FileCase>;
  close(): void;
}

let shared: Promise<{ registerFileText(name: string, text: string): void; dropFile(name: string): void; connect(): { query(sql: string): { toArray(): { toJSON(): Record<string, unknown> }[] }; close(): void } }> | undefined;

export async function openBench(): Promise<Bench> {
  shared ??= (async () => {
    const bundles = {
      mvp: { mainModule: join(DIST, 'duckdb-mvp.wasm'), mainWorker: join(DIST, 'duckdb-node-mvp.worker.cjs') },
      eh: { mainModule: join(DIST, 'duckdb-eh.wasm'), mainWorker: join(DIST, 'duckdb-node-eh.worker.cjs') },
    };
    const db = await duckdb.createDuckDB(bundles, new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), duckdb.NODE_RUNTIME);
    await db.instantiate();
    return db;
  })();
  const db = await shared;
  const conn = db.connect();
  const plain = (v: unknown) => (typeof v === 'bigint' ? Number(v) : v);
  const sql: Sql = async (query) =>
    conn
      .query(query)
      .toArray()
      .map((r) => Object.fromEntries(Object.entries(r.toJSON()).map(([k, v]) => [k, plain(v)])));
  let n = 0;
  return {
    sql,
    async add(path, text) {
      const read = readTable(text);
      n++;
      db.registerFileText('inbox.csv', await read.csv.text());
      await sql(`CREATE OR REPLACE TABLE inbox AS SELECT * FROM read_csv('inbox.csv', sample_size = 100000)`);
      db.dropFile('inbox.csv');
      await sql(rawSql(n, 'inbox', { wrapped: read.names.length }));
      return investigateFile(sql, n, path, read.names, readNotes(read));
    },
    close: () => conn.close(),
  };
}
