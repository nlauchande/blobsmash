// Acceptance tests for change 0018, rows 1 and 2: amounts apart from other differences, largest first.
import { beforeAll, describe, expect, it } from 'vitest';
import { differGroupExpr, largestFirstExpr, type Check } from '../../../src/match/sql';
import { openDb, type Db } from '../0007-match-two-files/duck';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});

const checks: Check[] = [
  { a: 'amount', b: 'total', kind: 'number', tolerance: 0.01 },
  { a: "day's date", b: 'date', kind: 'date', tolerance: 0 },
];

describe('groups of differences', () => {
  it('1. any failed number check makes a row a different amount', () => {
    const rows = db.rows(
      `SELECT id, ${differGroupExpr(checks)} AS g FROM (VALUES (1, ['amount']), (2, ['day''s date']), (3, ['amount', 'day''s date'])) t(id, failed) ORDER BY id`,
    );
    expect(rows.map((r) => r.g)).toEqual(['amount', 'other', 'amount']);
  });

  it('1. without number checks nothing is a different amount', () => {
    const rows = db.rows(`SELECT ${differGroupExpr(checks.slice(1))} AS g FROM (VALUES (['day''s date'])) t(failed)`);
    expect(rows.map((r) => r.g)).toEqual(['other']);
  });

  it('2. the largest difference comes first, whatever its sign', () => {
    const rows = db.rows(
      `SELECT x - y AS d FROM (VALUES (0, 500), (12, 10), (100, 0)) t(x, y) ORDER BY ${largestFirstExpr('x', 'y')}`,
    );
    expect(rows.map((r) => Number(r.d))).toEqual([-500, 100, 2]);
  });
});
