// Acceptance tests for change 0007: the SQL behind Match two files, run in a real DuckDB.
// Rows 1 to 6 and 8 of spec.md.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  compareSql,
  duplicateKeysSql,
  keyExpr,
  lookupSql,
  matchCountSql,
  reconcileSql,
} from '../../../src/match/sql';
import { openDb, type Db } from './duck';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});

const tables = (a: string, b: string) => {
  db.run('DROP TABLE IF EXISTS a; DROP TABLE IF EXISTS b;');
  db.run(`CREATE TABLE a AS ${a}`);
  db.run(`CREATE TABLE b AS ${b}`);
};

describe('match SQL', () => {
  it('key cleaning: case, spaces and leading zeros on digit-only keys', () => {
    tables(
      `SELECT * FROM (VALUES (' 00123 ', 'ABC '), ('0', 'x')) t(k, t)`,
      `SELECT * FROM (VALUES (123, 'abc'), (0, 'X')) t(k, t)`,
    );
    const keys = (table: 'a' | 'b', col: string, clean: boolean) =>
      db.rows(`SELECT ${keyExpr(table, col, clean)} AS key FROM ${table}`).map((r) => r.key);
    expect(keys('a', 'k', true)).toEqual(keys('b', 'k', true));
    expect(keys('a', 'k', true)).toEqual(['123', '0']);
    expect(keys('a', 't', true)).toEqual(keys('b', 't', true));
    expect(keys('a', 'k', false)).not.toEqual(keys('b', 'k', false));
  });

  it('add details: every A row in order, chosen B columns, first match or repeat', () => {
    tables(
      `SELECT * FROM (VALUES (1, 'C1'), (2, 'C9'), (3, 'C2'), (4, 'C1')) t(order_id, customer_id)`,
      `SELECT * FROM (VALUES ('C1', 'Thandi', 'Cape Town'), ('C2', 'Lebo', 'Durban'), ('C1', 'Thandi B', 'Paarl')) t(id, name, town)`,
    );
    const keys = [{ a: 'customer_id', b: 'id' }];
    const first = db.rows(lookupSql({ keys, bring: ['name'], clean: true, repeat: false, bName: 'customers' }));
    expect(first.map((r) => r.order_id)).toEqual([1, 2, 3, 4]);
    expect(first.map((r) => r.name)).toEqual(['Thandi', null, 'Lebo', 'Thandi']);
    expect(Object.keys(first[0]!)).toEqual(['order_id', 'customer_id', 'name']);
    const repeated = db.rows(lookupSql({ keys, bring: ['name', 'town'], clean: true, repeat: true, bName: 'customers' }));
    expect(repeated).toHaveLength(6);
    expect(repeated.filter((r) => r.order_id === 1).map((r) => r.town)).toEqual(['Cape Town', 'Paarl']);
  });

  it("name clash: B's copy is named after B's file", () => {
    tables(
      `SELECT * FROM (VALUES ('C1', 'Joburg')) t(id, city)`,
      `SELECT * FROM (VALUES ('C1', 'Cape Town')) t(id, city)`,
    );
    const rows = db.rows(lookupSql({ keys: [{ a: 'id', b: 'id' }], bring: ['city'], clean: true, repeat: false, bName: 'customers' }));
    expect(rows[0]).toEqual({ id: 'C1', city: 'Joburg', 'city (customers)': 'Cape Town' });
  });

  it('compare lists: both, only A, only B on a two-column key', () => {
    tables(
      `SELECT * FROM (VALUES ('Thandi', 'CPT'), ('Lebo', 'DBN'), ('Amara', 'JHB')) t(name, branch)`,
      `SELECT * FROM (VALUES ('thandi ', 'CPT'), ('Lebo', 'CPT'), ('Pieter', 'PTA'), ('Sipho', 'DBN')) t(full_name, office)`,
    );
    const rows = db.rows(
      compareSql({ keys: [{ a: 'name', b: 'full_name' }, { a: 'branch', b: 'office' }], clean: true, bName: 'billing' }),
    );
    const count = (v: string) => rows.filter((r) => r.found_in === v).length;
    expect([count('both'), count('only A'), count('only B')]).toEqual([1, 2, 3]);
    expect(rows.find((r) => r.found_in === 'both')).toMatchObject({ name: 'Thandi', full_name: 'thandi ' });
  });

  it('reconcile: tolerances, unmatched and duplicate keys', () => {
    tables(
      `SELECT * FROM (VALUES
         ('INV-1', 100.00, DATE '2026-11-03', 'SALES'),
         ('INV-2', 250.00, DATE '2026-11-04', 'SALES'),
         ('INV-3', 80.00,  DATE '2026-11-05', 'SALES'),
         ('INV-4', 60.00,  DATE '2026-11-05', 'sales '),
         ('INV-5', 10.00,  DATE '2026-11-06', 'SALES'),
         ('INV-6', 20.00,  DATE '2026-11-06', 'SALES'),
         ('INV-6', 20.00,  DATE '2026-11-06', 'SALES')) t(ref, amount, date, account)`,
      `SELECT * FROM (VALUES
         ('inv-1', 100.004, DATE '2026-11-05', 'SALES'),
         ('INV-2', 205.00,  DATE '2026-11-04', 'SALES'),
         ('INV-3', 80.00,   DATE '2026-11-12', 'SALES'),
         ('INV-4', 60.00,   DATE '2026-11-05', 'SALES'),
         ('INV-6', 20.00,   DATE '2026-11-06', 'SALES'),
         ('INV-7', 30.00,   DATE '2026-11-07', 'SALES')) t(invoice_no, total, posted_on, account_code)`,
    );
    const rows = db.rows(
      reconcileSql({
        keys: [{ a: 'ref', b: 'invoice_no' }],
        checks: [
          { a: 'amount', b: 'total', kind: 'number', tolerance: 0.01 },
          { a: 'date', b: 'posted_on', kind: 'date', tolerance: 3 },
          { a: 'account', b: 'account_code', kind: 'text', tolerance: 0 },
        ],
        clean: true,
        bName: 'ledger',
      }),
    );
    const statusOf = (ref: string) => rows.filter((r) => r.ref === ref).map((r) => r.status);
    expect(statusOf('INV-1')).toEqual(['agree']); // amount within 0.01, date within 3 days, key case
    expect(statusOf('INV-2')).toEqual(['differ']); // amount
    expect(statusOf('INV-3')).toEqual(['differ']); // date 7 days apart
    expect(statusOf('INV-4')).toEqual(['agree']); // text equal after cleaning
    expect(statusOf('INV-5')).toEqual(['only_a']);
    expect(statusOf('INV-6')).toEqual(['duplicate', 'duplicate']);
    expect(rows.filter((r) => r.invoice_no === 'INV-6').map((r) => r.status)).toContain('duplicate');
    expect(rows.filter((r) => r.invoice_no === 'INV-7').map((r) => r.status)).toEqual(['only_b']);
  });

  it('counts: matched rows on each side and repeated keys', () => {
    tables(
      `SELECT * FROM (VALUES ('C1'), ('C2'), ('C3'), (NULL)) t(customer_id)`,
      `SELECT * FROM (VALUES ('c1'), ('C2'), ('C2'), ('C4'), ('C4'), ('C4')) t(id)`,
    );
    const keys = [{ a: 'customer_id', b: 'id' }];
    expect(db.rows(matchCountSql(keys, true))[0]).toEqual({ a_matched: 2, a_rows: 4, b_matched: 3, b_rows: 6 });
    expect(db.rows(duplicateKeysSql('b', keys, true))[0]).toEqual({ keys: 2, rows: 5 });
    expect(db.rows(duplicateKeysSql('a', keys, true))[0]).toEqual({ keys: 0, rows: 0 });
  });

  it('escaping: hostile column names and values stay data', () => {
    const odd = `x"; DROP TABLE b; --`;
    tables(
      `SELECT * FROM (VALUES ('O''Brien', 1)) t("${odd.replace(/"/g, '""')}", n)`,
      `SELECT * FROM (VALUES ('o''brien', 'ok')) t(name, note)`,
    );
    const rows = db.rows(lookupSql({ keys: [{ a: odd, b: 'name' }], bring: ['note'], clean: true, repeat: false, bName: `it's "b"` }));
    expect(rows[0]!.note).toBe('ok');
    expect(db.rows('SELECT count(*) AS n FROM b')[0]!.n).toBe(1);
  });
});
