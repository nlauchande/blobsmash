// Runs src/match/result.ts on the real DuckDB of 0007's duck.ts. Not a test file itself.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Match, Sources } from '../../../src/match/pairs';
import { referenceSql } from '../../../src/match/pairs';
import type { Db as ResultDb } from '../../../src/match/result';
import { asTable, type Side } from '../../../src/match/sql';
import type { Db, Row } from '../0007-match-two-files/duck';

export const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0009-'));
export const cleanUp = () => rmSync(dir, { recursive: true, force: true });

export const setTables = (db: Db, a: string, b: string) => {
  db.run('DROP TABLE IF EXISTS a; DROP TABLE IF EXISTS b;');
  db.run(`CREATE TABLE a AS ${a}`);
  db.run(`CREATE TABLE b AS ${b}`);
};

export function sourcesOf(db: Db): Sources {
  const of = (side: Side) => ({ from: side, row: `${side}.rowid`, columns: db.rows(`DESCRIBE ${side}`).map((r) => String(r.column_name)) });
  return { a: of('a'), b: of('b') };
}

let files = 0;
const csv = (db: Db, select: string, header: boolean) => {
  // A new name each time: the Node build keeps a written file open.
  const path = join(dir, `out-${files++}.csv`);
  db.run(`COPY (${select}) TO '${path}' (FORMAT csv, HEADER ${header})`);
  return new Uint8Array(readFileSync(path));
};

export const resultDb = (db: Db): ResultDb => ({
  rows: async (sql) => db.rows(sql),
  csvFrom: async (select, header = true) => csv(db, select, header),
});

/** What Match gave before pairs: the reference query as a table of whole rows, and the CSV of it. */
export function reference(db: Db, m: Match, select = 'SELECT * FROM m_reference'): { rows: Row[]; csv: string } {
  db.run(asTable(referenceSql(m), 'm_reference'));
  return { rows: db.rows(select).map(plain), csv: new TextDecoder().decode(csv(db, select, true)) };
}

/** Lists come back as Arrow vectors; this makes rows comparable. */
export const plain = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v && typeof v === 'object' && 'toArray' in v ? [...(v as unknown as Iterable<unknown>)] : v]));
