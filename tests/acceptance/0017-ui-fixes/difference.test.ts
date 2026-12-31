// Acceptance tests for change 0017, row 2: differences are A minus B, in a real DuckDB.
import { beforeAll, describe, expect, it } from 'vitest';
import { differenceExpr } from '../../../src/match/sql';
import { openDb, type Db } from '../0007-match-two-files/duck';

let db: Db;
beforeAll(async () => {
  db = await openDb();
});

const difference = (kind: 'number' | 'date', a: string, b: string) =>
  db.rows(`SELECT ${differenceExpr(kind, 'x', 'y')} AS d FROM (SELECT '${a}' AS x, '${b}' AS y)`)[0]!.d;

describe('differenceExpr', () => {
  it('amounts: A minus B', () => {
    expect(Number(difference('number', '13040.45', '12040.45'))).toBe(1000);
    expect(Number(difference('number', '10', '12.5'))).toBe(-2.5);
  });

  it('dates: days from B to A', () => {
    expect(difference('date', '2026-11-03', '2026-11-01')).toBe('2 days');
    expect(difference('date', '2026-11-01', '2026-11-03')).toBe('-2 days');
  });
});
