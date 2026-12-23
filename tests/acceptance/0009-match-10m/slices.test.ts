// Acceptance tests for change 0009: downloads written in slices are the same files as before.
// Rows 4, 5 and 8 of spec.md.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { BigWorkbook } from '../../../src/match/big-workbook';
import { windows, type Match } from '../../../src/match/pairs';
import { MatchResult } from '../../../src/match/result';
import { differSql } from '../../../src/match/sql';
import { parseCsv } from '../../../src/table/csv';
import { readWorkbook, rowsToSheet, writeWorkbook } from '../../../src/table/xlsx';
import { openDb, type Db } from '../0007-match-two-files/duck';
import { cleanUp, reference, resultDb, setTables, sourcesOf } from './helpers';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});
afterAll(cleanUp);

const checks = [
  { a: 'amount', b: 'total', kind: 'number' as const, tolerance: 0.01 },
  { a: 'note', b: 'note', kind: 'text' as const, tolerance: 0 },
];
const base = { keys: [{ a: 'id', b: 'ref' }], clean: true, bName: 'other "file"' };
const matches: Match[] = [
  { ...base, goal: 'lookup', bring: ['total', 'note'], repeat: false },
  { ...base, goal: 'lookup', bring: ['total', 'note'], repeat: true },
  { ...base, goal: 'compare' },
  { ...base, goal: 'reconcile', checks, duplicates: true },
];

// Values that CSV has to quote, blanks and NULLs, and keys that repeat on each side.
const tables = () =>
  setTables(
    db,
    `SELECT i % 11 AS id, i * 1.5 AS amount, CASE i % 5 WHEN 0 THEN NULL WHEN 1 THEN '' WHEN 2 THEN 'a, "b"' WHEN 3 THEN E'two\\nlines' ELSE ' é ' END AS note FROM range(17) t(i)`,
    `SELECT i % 13 + 4 AS ref, i * 1.5 + 6 AS total, CASE i % 3 WHEN 0 THEN NULL WHEN 1 THEN ' é ' ELSE 'x' END AS note FROM range(15) t(i)`,
  );

describe('downloads in slices', () => {
  it('the CSV is byte for byte the one written at once, for every goal, group and slice size', async () => {
    tables();
    for (const m of matches) {
      for (const sliceRows of [1, 2, 7, 1000]) {
        const result = new MatchResult(resultDb(db), m, sourcesOf(db), sliceRows);
        await result.build(true);
        const all = reference(db, m);
        const steps: number[] = [];
        expect(await (await result.csv({}, (_, of) => steps.push(of))).text()).toBe(all.csv);
        expect(steps).toHaveLength(steps[0]!);
        expect(steps[0]).toBe(Math.ceil(all.rows.length / sliceRows));
        const column = m.goal === 'compare' ? 'found_in' : m.goal === 'reconcile' ? 'status' : undefined;
        if (!column) continue;
        for (const group of [...new Set(all.rows.map((r) => String(r[column])))]) {
          const want = reference(db, m, `SELECT * FROM m_reference WHERE ${column} = '${group}'`);
          expect(await (await result.csv({ group })).text()).toBe(want.csv);
          expect(await result.count({ group })).toBe(want.rows.length);
        }
      }
    }
  }, 60_000);

  it('the list of failed checks is the same too', async () => {
    setTables(db, `SELECT i AS id, i * 1.5 AS amount, 'n' || (i % 3) AS note FROM range(20) t(i)`, `SELECT i AS ref, i * 1.5 + i % 2 AS total, 'n' || (i % 4) AS note FROM range(20) t(i)`);
    const m = matches[3]!;
    const view = { group: 'differ', differFrom: 'main' };
    const want = reference(db, m, differSql({ table: 'm_reference', keys: m.keys, checks, aColumns: ['id', 'amount', 'note'], aName: 'main', bName: m.bName }));
    expect(want.rows.length).toBeGreaterThan(10);
    // A result that fits in one slice: byte for byte.
    const small = new MatchResult(resultDb(db), m, sourcesOf(db));
    await small.build(true);
    expect(await (await small.csv(view)).text()).toBe(want.csv);
    expect(await small.first(view, 5, async (select) => db.rows(select))).toEqual(want.rows.slice(0, 5));
    // In slices: the same rows, always in A's order (DuckDB groups a short list by which checks failed).
    const sliced = new MatchResult(resultDb(db), m, sourcesOf(db), 2);
    await sliced.build(true);
    const lines = (await (await sliced.csv(view)).text()).split('\n').slice(1, -1);
    expect([...lines].sort()).toEqual(want.csv.split('\n').slice(1, -1).sort());
    const ids = lines.map((l) => Number(l.split(',')[0]));
    expect(ids).toEqual([...ids].sort((x, y) => x - y));
    expect(await sliced.count(view)).toBe(want.rows.length);
  });

  it('a group with no rows gives just the header', async () => {
    setTables(db, `SELECT 1 AS id, 2 AS amount, 'x' AS note`, `SELECT 1 AS ref, 2 AS total, 'x' AS note`);
    const m = matches[2]!;
    const result = new MatchResult(resultDb(db), m, sourcesOf(db));
    await result.build(true);
    expect(await (await result.csv({ group: 'only A' })).text()).toBe('found_in,id,amount,note,ref,total,"note (other ""file"")"\n');
  });

  it('blocks join into slices that never pass the limit and miss nothing', () => {
    const blocks = [{ block: 0, n: 50, b: 1 }, { block: 1, n: 30, b: 2 }, { block: 4, n: 40, b: 0 }, { block: 5, n: 50, b: 4 }, { block: 9, n: 1, b: 1 }];
    expect(windows(blocks, 50, 100)).toEqual([{ lo: 0, hi: 100, rows: 80, b: 3 }, { lo: 200, hi: 500, rows: 91, b: 5 }]);
    expect(windows(blocks, 50, 90)).toEqual([{ lo: 0, hi: 100, rows: 80, b: 3 }, { lo: 200, hi: 300, rows: 90, b: 4 }, { lo: 450, hi: 500, rows: 1, b: 1 }]);
  });

  it('the size said before a big download is close', async () => {
    setTables(db, `SELECT i AS id, 'name ' || i AS name FROM range(50000) t(i)`, `SELECT i AS ref, 'town ' || (i % 7) AS town FROM range(20000, 70000) t(i)`);
    const m: Match = { ...base, goal: 'compare' };
    const result = new MatchResult(resultDb(db), m, sourcesOf(db));
    await result.build(false);
    const real = (await result.csv({})).size;
    const said = await result.csvSize({}, await result.count({}));
    expect(Math.abs(said - real) / real).toBeLessThan(0.05);
  });
});

describe('big Excel files', () => {
  it('cell for cell the same workbook as the one written at once', async () => {
    tables();
    const m = matches[3]!;
    const result = new MatchResult(resultDb(db), m, sourcesOf(db), 5);
    await result.build(true);
    const rows = parseCsv(reference(db, m).csv, ',');
    const summary = [['Group', 'Rows'], [], ['agree', '3'], [' <b> & "c" ', '007']];

    const out: Uint8Array[] = [];
    const book = new BigWorkbook(['Summary', 'Agree & co'], (bytes) => out.push(bytes));
    book.nextSheet();
    book.addRows(summary);
    book.nextSheet();
    await result.csvPieces({}, 1000, 2, async (csv) => book.addRows(parseCsv(new TextDecoder().decode(csv), ',')));
    book.finish();
    const bytes = new Uint8Array(Buffer.concat(out));

    const plain = writeWorkbook([rowsToSheet('Summary', summary), rowsToSheet('Agree & co', rows)]);
    expect(readWorkbook(bytes)).toEqual(readWorkbook(plain));
    expect(Object.keys(unzipSync(bytes))[0]).toBe('[Content_Types].xml');
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(Object.keys(unzipSync(plain)).sort());
  });

  it("stops at the sheet's limit", async () => {
    tables();
    const result = new MatchResult(resultDb(db), matches[2]!, sourcesOf(db), 5);
    await result.build(true);
    const want = reference(db, matches[2]!).csv;
    let got = '';
    await result.csvPieces({}, 12, 4, async (csv) => void (got += new TextDecoder().decode(csv)));
    expect(parseCsv(got, ',')).toEqual(parseCsv(want, ',').slice(0, 13));
  });
});
