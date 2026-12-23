// Acceptance tests for change 0009: a match kept as pairs of row numbers gives exactly the rows
// of the whole-row queries (lookupSql, compareSql, reconcileSql). Rows 1 to 3, 6 and 7 of spec.md.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Match } from '../../../src/match/pairs';
import { MatchResult, StaleResult, TooManyRows } from '../../../src/match/result';
import { bOutputName, type Check } from '../../../src/match/sql';
import { quoteIdent } from '../../../src/filter/query';
import { openDb, type Db } from '../0007-match-two-files/duck';
import { cleanUp, plain, reference, resultDb, setTables, sourcesOf } from './helpers';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});
afterAll(cleanUp);

/** The pair-based rows, read back `sliceRows` at a time. */
async function rowsOf(m: Match, sliceRows = 3) {
  const result = new MatchResult(resultDb(db), m, sourcesOf(db), sliceRows);
  await result.build(true);
  const rows: Record<string, unknown>[] = [];
  await result.eachSlice({}, async (select) => void rows.push(...db.rows(select).map(plain)));
  return { result, rows };
}

async function same(m: Match) {
  const want = reference(db, m).rows;
  const { result, rows } = await rowsOf(m);
  expect(rows).toEqual(want);
  if (want.length) expect(Object.keys(rows[0]!)).toEqual(Object.keys(want[0]!));
  return { result, rows };
}

// 0007's tables.
const orders = [
  `SELECT * FROM (VALUES (1, 'C1'), (2, 'C9'), (3, 'C2'), (4, 'C1')) t(order_id, customer_id)`,
  `SELECT * FROM (VALUES ('C1', 'Thandi', 'Cape Town'), ('C2', 'Lebo', 'Durban'), ('C1', 'Thandi B', 'Paarl')) t(id, name, town)`,
] as const;
const people = [
  `SELECT * FROM (VALUES ('Thandi', 'CPT'), ('Lebo', 'DBN'), ('Amara', 'JHB')) t(name, branch)`,
  `SELECT * FROM (VALUES ('thandi ', 'CPT'), ('Lebo', 'CPT'), ('Pieter', 'PTA'), ('Sipho', 'DBN')) t(full_name, office)`,
] as const;
const invoices = [
  `SELECT * FROM (VALUES
     ('INV-1', 100.00, DATE '2026-11-03', 'SALES'), ('INV-2', 250.00, DATE '2026-11-04', 'SALES'),
     ('INV-3', 80.00, DATE '2026-11-05', 'SALES'), ('INV-4', 60.00, DATE '2026-11-05', 'sales '),
     ('INV-5', 10.00, DATE '2026-11-06', 'SALES'), ('INV-6', 20.00, DATE '2026-11-06', 'SALES'),
     ('INV-6', 20.00, DATE '2026-11-06', 'SALES')) t(ref, amount, date, account)`,
  `SELECT * FROM (VALUES
     ('inv-1', 100.004, DATE '2026-11-05', 'SALES'), ('INV-2', 205.00, DATE '2026-11-04', 'SALES'),
     ('INV-3', 80.00, DATE '2026-11-12', 'SALES'), ('INV-4', 60.00, DATE '2026-11-05', 'SALES'),
     ('INV-6', 20.00, DATE '2026-11-06', 'SALES'), ('INV-7', 30.00, DATE '2026-11-07', 'SALES')) t(invoice_no, total, posted_on, account_code)`,
] as const;
const invoiceChecks: Check[] = [
  { a: 'amount', b: 'total', kind: 'number', tolerance: 0.01 },
  { a: 'date', b: 'posted_on', kind: 'date', tolerance: 3 },
  { a: 'account', b: 'account_code', kind: 'text', tolerance: 0 },
];
const reconcile = (duplicates: boolean): Match => ({ goal: 'reconcile', keys: [{ a: 'ref', b: 'invoice_no' }], checks: invoiceChecks, clean: true, bName: 'ledger', duplicates });

describe('pairs give the same rows as the whole-row queries', () => {
  it('add details: first match and repeat', async () => {
    setTables(db, ...orders);
    for (const repeat of [false, true]) {
      const { result } = await same({ goal: 'lookup', keys: [{ a: 'customer_id', b: 'id' }], bring: ['name', 'town'], clean: true, repeat, bName: 'customers' });
      expect(await result.counts()).toEqual(new Map([['matched', repeat ? 5 : 3], ['missing', 1]]));
    }
  });

  it('compare two lists, on a two-column key', async () => {
    setTables(db, ...people);
    const { result } = await same({ goal: 'compare', keys: [{ a: 'name', b: 'full_name' }, { a: 'branch', b: 'office' }], clean: true, bName: 'billing' });
    expect(await result.counts()).toEqual(new Map([['both', 1], ['only A', 2], ['only B', 3]]));
  });

  it('reconcile: status and failed columns', async () => {
    setTables(db, ...invoices);
    const { result, rows } = await same(reconcile(true));
    expect(rows.filter((r) => r.status === 'differ').map((r) => [r.ref, r.failed])).toEqual([['INV-2', ['amount']], ['INV-3', ['date']]]);
    expect(await result.count({})).toBe(8);
    expect(await result.count({ group: 'differ', differFrom: 'invoices' })).toBe(2);
  });

  it('reconcile: sums per group are those of the whole rows', async () => {
    setTables(
      db,
      `SELECT i AS id, round(hash(i)::DOUBLE / 1e17, 2) + 0.1 AS amount FROM range(20000) t(i)`,
      `SELECT i AS id, round(hash(i)::DOUBLE / 1e17, 2) + CASE WHEN i % 7 = 0 THEN 0.3 ELSE 0.1 END AS amount FROM range(100, 20600) t(i) ORDER BY hash(i)`,
    );
    const m: Match = { goal: 'reconcile', keys: [{ a: 'id', b: 'id' }], checks: [{ a: 'amount', b: 'amount', kind: 'number', tolerance: 0.01 }], clean: true, bName: 'b', duplicates: false };
    reference(db, m);
    const want = db.rows(`SELECT status, coalesce(sum(amount), 0) AS sa, coalesce(sum("amount (b)"), 0) AS sb FROM m_reference GROUP BY 1`);
    const result = new MatchResult(resultDb(db), m, sourcesOf(db));
    await result.build(false);
    // To the last bit: the same numbers added in the same order.
    expect(await result.sums('a', 'amount')).toEqual(new Map(want.map((r) => [r.status, r.sa])));
    expect(await result.sums('b', 'amount')).toEqual(new Map(want.map((r) => [r.status, r.sb])));
  });

  it('no rows match, blank keys, and hostile names', async () => {
    const odd = `x"; DROP TABLE b; --`;
    setTables(
      db,
      `SELECT * FROM (VALUES ('O''Brien', 1), (NULL, 2), ('', 3)) t(${quoteIdent(odd)}, n)`,
      `SELECT * FROM (VALUES ('nobody', 'ok'), (NULL, 'x'), (' ', 'y')) t(name, "it's")`,
    );
    const keys = [{ a: odd, b: 'name' }];
    const base = { keys, clean: true, bName: `it's "b" \\1` };
    await same({ ...base, goal: 'lookup', bring: ["it's"], repeat: false });
    await same({ ...base, goal: 'lookup', bring: [], repeat: true });
    await same({ ...base, goal: 'compare' });
    const { result } = await same({ ...base, goal: 'reconcile', checks: [{ a: odd, b: "it's", kind: 'text', tolerance: 0 }], duplicates: true });
    expect(await result.counts()).toEqual(new Map([['only_a', 3], ['only_b', 3]]));
    await same({ ...base, goal: 'reconcile', checks: [], duplicates: true });
  });

  it('the same column names on both sides, and names the result itself uses', async () => {
    setTables(
      db,
      `SELECT * FROM (VALUES (1, 'a', 'x', 'p', 5), (2, 'b', 'y', 'q', 6)) t(id, status, found_in, "City", failed)`,
      `SELECT * FROM (VALUES (2, 'c', 'z', 'r', 7), (3, 'd', 'w', 's', 8)) t(id, status, found_in, city, failed)`,
    );
    const base = { keys: [{ a: 'id', b: 'id' }], clean: true, bName: 'other' };
    await same({ ...base, goal: 'lookup', bring: ['city', 'status', 'id'], repeat: false });
    await same({ ...base, goal: 'compare' });
    await same({ ...base, goal: 'reconcile', checks: [{ a: 'status', b: 'status', kind: 'text', tolerance: 0 }], duplicates: false });
    expect(bOutputName('status', ['status'], 'other')).toBe('status (other)');
  });

  it('120 matches on random tables with blanks, repeats, odd numbers and two-column keys', async () => {
    let seed = 9;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T>(xs: T[]) => xs[rnd(xs.length)]!;
    const table = (rows: number, names: string[]) => {
      const row = () =>
        `(${pick(["'1'", "'01'", "' 1'", "'2'", "'2 '", "'AB 1'", "'ab1'", "''", 'NULL', "'0'", "'00'"])}, ${pick(["'x'", "'X '", "'y'", 'NULL', "''"])}, ` +
        `${pick(['1.0', '1.005', '1.5', 'NULL', '-2'])}::DOUBLE, ${pick(["'2026-01-01'", "'2026-01-03'", "'2026-02-01'", 'NULL'])}::DATE, ${rnd(99)})`;
      return `SELECT * FROM (VALUES ${Array.from({ length: rows }, row).join(', ')}) t(${names.map(quoteIdent).join(', ')})`;
    };
    for (let i = 0; i < 40; i++) {
      setTables(db, table(1 + rnd(9), ['k', 'k2', 'amount', 'day', 'n']), table(1 + rnd(9), pick([['k', 'k2', 'amount', 'day', 'n'], ['key', 'k2', 'total', 'on', 'm']])));
      const [bk, bk2, total, on, extra] = sourcesOf(db).b.columns as [string, string, string, string, string];
      const base = { keys: rnd(2) ? [{ a: 'k', b: bk }] : [{ a: 'k', b: bk }, { a: 'k2', b: bk2 }], clean: rnd(3) > 0, bName: 'b file' };
      await same({ ...base, goal: 'lookup', bring: rnd(2) ? [extra, total] : [bk2, bk, on], repeat: rnd(2) > 0 });
      await same({ ...base, goal: 'compare' });
      await same({
        ...base,
        goal: 'reconcile',
        duplicates: true,
        checks: [
          { a: 'amount', b: total, kind: 'number', tolerance: 0.01 },
          { a: 'day', b: on, kind: 'date', tolerance: rnd(4) },
          { a: 'k2', b: bk2, kind: 'text', tolerance: 0 },
        ],
      });
    }
  }, 120_000);
});

describe('limits', () => {
  it('a key that repeats in both files is counted first, and refused when it would give too many rows', async () => {
    setTables(db, `SELECT 'ZA' AS country, i FROM range(1000) t(i)`, `SELECT 'za' AS country, i FROM range(2000) t(i)`);
    const m: Match = { goal: 'compare', keys: [{ a: 'country', b: 'country' }], clean: true, bName: 'b' };
    const tooMany = await new MatchResult(resultDb(db), m, sourcesOf(db)).build(true, 1_999_999).catch((e: unknown) => e);
    expect(tooMany).toBeInstanceOf(TooManyRows);
    expect((tooMany as TooManyRows).count).toBe(2_000_000);
    const first: Match = { goal: 'lookup', keys: m.keys, bring: ['i'], clean: true, repeat: false, bName: 'b' };
    await expect(new MatchResult(resultDb(db), first, sourcesOf(db)).build(true, 10)).resolves.toBeUndefined();
  });

  it('closing a result frees its pairs and stops whatever is still reading it', async () => {
    setTables(db, ...people);
    const { result } = await rowsOf({ goal: 'compare', keys: [{ a: 'name', b: 'full_name' }], clean: true, bName: 'b' }, 2);
    let slices = 0;
    const reading = result.eachSlice({}, async () => {
      if (++slices === 1) void result.close();
    });
    await expect(reading).rejects.toBeInstanceOf(StaleResult);
    await result.close();
    expect(slices).toBe(1);
    expect(db.rows(`SELECT count(*) AS n FROM duckdb_tables() WHERE table_name IN ('m_pairs', 'm_rows', 'm_slice')`)[0]!.n).toBe(0);
  });

  it('more than 64 checks still say which failed', async () => {
    const cols = Array.from({ length: 70 }, (_, i) => `i AS c${i}`).join(', ');
    setTables(db, `SELECT 1 AS id, ${cols} FROM range(1) t(i)`, `SELECT 1 AS id, ${cols.replace('i AS c69', '5 AS c69').replace('i AS c0,', '5 AS c0,')} FROM range(1) t(i)`);
    const checks = Array.from({ length: 70 }, (_, i): Check => ({ a: `c${i}`, b: `c${i}`, kind: 'number', tolerance: 0 }));
    const { result, rows } = await same({ goal: 'reconcile', keys: [{ a: 'id', b: 'id' }], checks, clean: true, bName: 'b', duplicates: false });
    expect(rows[0]!.failed).toEqual(['c0', 'c69']);
    expect(await result.count({ group: 'differ', differFrom: 'a' })).toBe(2);
  });
});
