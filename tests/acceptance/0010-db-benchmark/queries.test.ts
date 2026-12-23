import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fingerprintQueries } from '../../../bench/fingerprint';
import { csv, groupbyTable, joinTables, type Table } from '../../../bench/generate';
import reference from '../../../bench/reference.json';
import { openDb, type Db } from '../0007-match-two-files/duck';

const ROWS = 20_000;
const read = (file: string) => readFileSync(join(import.meta.dirname, '../../../bench', file), 'utf8');

/** The list on duckdblabs.github.io/db-benchmark, in its order. */
const GROUPBY = [
  'sum v1 by id1',
  'sum v1 by id1:id2',
  'sum v1 mean v3 by id3',
  'mean v1:v3 by id4',
  'sum v1:v3 by id6',
  'median v3 sd v3 by id4 id5',
  'max v1 - min v2 by id3',
  'largest two v3 by id6',
  'regression v1 v2 by id2 id4',
  'sum v3 count by id1:id6',
];
const JOIN = ['small inner on int', 'medium inner on int', 'medium outer on int', 'medium inner on factor', 'big inner on int'];

type Row = Record<string, number | string>;
const rowsOf = (table: Table): Row[] =>
  Array.from({ length: table.rows }, (_, i) => Object.fromEntries(table.columns.map((c) => [c.name, c.at(i)])));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => sum(values) / values.length;

function median(values: number[]) {
  const v = [...values].sort((a, b) => a - b);
  return (v[Math.floor((v.length - 1) / 2)]! + v[Math.ceil((v.length - 1) / 2)]!) / 2;
}
const sd = (values: number[]) => Math.sqrt(sum(values.map((v) => (v - mean(values)) ** 2)) / (values.length - 1));
function r2(a: number[], b: number[]) {
  const [ma, mb] = [mean(a), mean(b)];
  const cov = sum(a.map((v, i) => (v - ma) * (b[i]! - mb)));
  return cov ** 2 / (sum(a.map((v) => (v - ma) ** 2)) * sum(b.map((v) => (v - mb) ** 2)));
}

let db: Db;
let folder: string;
beforeAll(async () => {
  db = await openDb();
  folder = mkdtempSync(join(tmpdir(), 'blobsmash-bench-'));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function load(name: string, table: Table) {
  const file = join(folder, `${table.name}.csv`);
  writeFileSync(file, [...csv(table)].join(''));
  db.run(`CREATE OR REPLACE TABLE ${name} AS SELECT * FROM read_csv('${file}', sample_size = 100000)`);
}

function ask(q: { sql: string; check_sql: string }, fingerprint: string) {
  db.run(q.sql);
  const count = Number(db.rows('SELECT count(*) AS n FROM ans')[0]!.n);
  const check = Object.values(db.rows(q.check_sql)[0]!).map(Number);
  const print = Object.values(db.rows(fingerprint)[0]!).map(Number);
  db.run('DROP TABLE ans');
  return { count, check, print };
}

const close = (got: number[], want: number[], name: string) => {
  expect(got, name).toHaveLength(want.length);
  got.forEach((v, i) => expect(Math.abs(v - want[i]!) / Math.max(1, Math.abs(want[i]!)), name).toBeLessThan(1e-9));
};

describe('the questions', () => {
  it('are the reference’s, in its order', () => {
    expect(reference.questions.groupby.map((q) => q.question)).toEqual(GROUPBY);
    expect(reference.questions.join.map((q) => q.question)).toEqual(JOIN);
    expect(reference.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('are run from the reference’s own code, by every engine', () => {
    const python = read('engines/run.py');
    expect(python).toContain('reference.json');
    expect(python).toContain('q[engine]');
    expect(python).toContain('con.execute(q["sql"])');
    expect(python).not.toMatch(/GROUP BY|group_by\(|groupby\(|\.merge\(|\.join\(medium/);
    expect(read('engines/blobsmash.ts')).toContain('ask(q.sql, q.check_sql');
    expect(read('web/main.ts')).toContain("from '../../src/filter/engine'");
    expect(read('web/main.ts')).not.toMatch(/GROUP BY|JOIN/);
  });
});

describe('DuckDB-WASM gives the right answer', () => {
  it('to every groupby question', () => {
    const table = groupbyTable(ROWS);
    load('x', table);
    const x = rowsOf(table);
    const groups = (...keys: string[]) => {
      const found = new Map<string, Row[]>();
      for (const row of x) {
        const key = keys.map((k) => row[k]).join('|');
        found.get(key)?.push(row) ?? found.set(key, [row]);
      }
      return [...found.values()];
    };
    const col = (rows: Row[], name: string) => rows.map((r) => r[name] as number);
    /** Rows in the answer, then what the reference sums to check it. */
    const by = (keys: string[], ...values: ((rows: Row[]) => number)[]) => {
      const all = groups(...keys);
      return [all.length, ...values.map((v) => sum(all.map(v)))];
    };
    const total = (name: string) => (rows: Row[]) => sum(col(rows, name));
    const average = (name: string) => (rows: Row[]) => mean(col(rows, name));
    const topTwo = groups('id6').flatMap((rows) => col(rows, 'v3').sort((a, b) => b - a).slice(0, 2));
    const want = [
      by(['id1'], total('v1')),
      by(['id1', 'id2'], total('v1')),
      by(['id3'], total('v1'), average('v3')),
      by(['id4'], average('v1'), average('v2'), average('v3')),
      by(['id6'], total('v1'), total('v2'), total('v3')),
      null, // groups of one row have no standard deviation: below, on fewer groups
      by(['id3'], (rows) => Math.max(...col(rows, 'v1')) - Math.min(...col(rows, 'v2'))),
      [topTwo.length, sum(topTwo)],
      null,
      by(['id1', 'id2', 'id3', 'id4', 'id5', 'id6'], total('v3'), (rows) => rows.length),
    ];
    const prints = fingerprintQueries('groupby');
    reference.questions.groupby.forEach((q, i) => {
      if (!want[i]) return;
      const got = ask(q, prints[i]!);
      close([got.count, ...got.check], want[i], q.question);
      expect(got.print.every(Number.isFinite), q.question).toBe(true);
    });
    // Ten groups a key instead of a hundred, so that every group has rows enough.
    for (const row of x) for (const k of ['id2', 'id4', 'id5']) row[k] = Number(String(row[k]).replace('id', '')) % 10;
    db.run("CREATE OR REPLACE TABLE x AS SELECT * REPLACE (ltrim(id2, 'id')::INT % 10 AS id2, id4 % 10 AS id4, id5 % 10 AS id5) FROM x");
    const [, , , , , q6, , , q9] = reference.questions.groupby;
    const got6 = ask(q6!, prints[5]!);
    close([got6.count, ...got6.check], by(['id4', 'id5'], (r) => median(col(r, 'v3')), (r) => sd(col(r, 'v3'))), q6!.question);
    const got9 = ask(q9!, prints[8]!);
    close([got9.count, ...got9.check], by(['id2', 'id4'], (r) => r2(col(r, 'v1'), col(r, 'v2'))), q9!.question);
  });

  it('to every join question, with each value beside the right key', () => {
    const [x, ...others] = [...joinTables(ROWS)] as [Table, Table, Table, Table];
    load('x', x);
    ['small', 'medium', 'big'].forEach((name, i) => load(name, others[i]!));
    const left = rowsOf(x);
    const plan = [[0, 'id1'], [1, 'id2'], [1, 'id2', 'outer'], [1, 'id5'], [2, 'id3']] as const;
    reference.questions.join.forEach((q, i) => {
      const [table, key, outer] = plan[i]!;
      const right = new Map(rowsOf(others[table]!).map((r) => [r[key], r]));
      const pairs = left.map((l) => [l, right.get(l[key]!)] as const).filter(([, r]) => r || outer);
      const got = ask(q, fingerprintQueries('join')[i]!);
      const v1 = sum(pairs.map(([l]) => l.v1 as number));
      const v2 = sum(pairs.map(([, r]) => (r?.v2 as number) ?? 0));
      close([got.count, ...got.check], [pairs.length, v1, v2], q.question);
      // The fingerprint's first two numbers: v1 and v2, weighted by the row's id1.
      const weight = (l: Row) => ((l.id1 as number) % 97) + 1;
      const w1 = sum(pairs.map(([l]) => weight(l) * (l.v1 as number)));
      const w2 = sum(pairs.map(([l, r]) => weight(l) * ((r?.v2 as number) ?? 0)));
      close(got.print.slice(0, 2), [w1, w2], `${q.question}, fingerprint`);
    });
  });
});
