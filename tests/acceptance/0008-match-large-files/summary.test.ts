// Acceptance tests for change 0008: the one-pass key summary and spaces inside keys.
// Rows 1 and 2 of spec.md.
import { beforeAll, describe, expect, it } from 'vitest';
import { duplicateKeysSql, keyExpr, keySummarySql, matchCountSql } from '../../../src/match/sql';
import { openDb, type Db } from '../0007-match-two-files/duck';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});

const tables = (a: string, b: string) => {
  db.run('DROP TABLE IF EXISTS a; DROP TABLE IF EXISTS b;');
  db.run(`CREATE TABLE a AS ${a}`);
  db.run(`CREATE TABLE b AS ${b}`);
};

describe('key summary', () => {
  it('gives the same counts as the separate count and duplicate queries', () => {
    tables(
      `SELECT * FROM (VALUES ('C1', 1), ('C2', 2), ('C2', 3), ('C3', 4), (NULL, 5), ('c9', 6)) t(id, n)`,
      `SELECT * FROM (VALUES (' c1', 'x'), ('C2', 'y'), ('C4', 'z'), ('C4', 'w'), ('C4', 'v'), ('', 'u')) t(cust, v)`,
    );
    for (const clean of [true, false]) {
      const keys = [{ a: 'id', b: 'cust' }];
      const [s] = db.rows(keySummarySql(keys, clean));
      const [c] = db.rows(matchCountSql(keys, clean));
      const [da] = db.rows(duplicateKeysSql('a', keys, clean));
      const [dbb] = db.rows(duplicateKeysSql('b', keys, clean));
      expect(s).toEqual({
        ...c,
        a_dup_keys: da!.keys,
        a_dup_rows: da!.rows,
        b_dup_keys: dbb!.keys,
        b_dup_rows: dbb!.rows,
      });
    }
    const [s] = db.rows(keySummarySql([{ a: 'id', b: 'cust' }], true));
    expect(s).toEqual({
      a_matched: 3, a_rows: 6, b_matched: 2, b_rows: 6,
      a_dup_keys: 1, a_dup_rows: 2, b_dup_keys: 1, b_dup_rows: 3,
    });
  });

  it('works on a two-column key', () => {
    tables(
      `SELECT * FROM (VALUES ('Thandi', 'CPT'), ('Lebo', 'DBN')) t(name, branch)`,
      `SELECT * FROM (VALUES ('thandi', 'CPT'), ('Lebo', 'CPT')) t(full_name, office)`,
    );
    const [s] = db.rows(keySummarySql([{ a: 'name', b: 'full_name' }, { a: 'branch', b: 'office' }], true));
    expect(s).toMatchObject({ a_matched: 1, b_matched: 1, a_dup_keys: 0, b_dup_keys: 0 });
  });

  it('key cleaning ignores spaces inside a key, as in ID numbers', () => {
    tables(
      `SELECT * FROM (VALUES ('600101 0000 037'), ('AB 12')) t(k)`,
      `SELECT * FROM (VALUES ('6001010000037'), ('ab12')) t(k)`,
    );
    const keys = (table: 'a' | 'b', clean: boolean) =>
      db.rows(`SELECT ${keyExpr(table, 'k', clean)} AS key FROM ${table}`).map((r) => r.key);
    expect(keys('a', true)).toEqual(keys('b', true));
    expect(keys('a', false)).not.toEqual(keys('b', false));
  });
});
