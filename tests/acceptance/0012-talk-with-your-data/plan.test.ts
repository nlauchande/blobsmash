// Acceptance tests for change 0012: a plan becomes SQL and gives the right rows. Rows 2 and 3 of spec.md.
import { beforeAll, describe, expect, it } from 'vitest';
import { describePlan, planProblems, planSql, type Plan } from '../../../src/ask/plan';
import type { Column } from '../../../src/filter/query';
import { openDb, type Db } from '../0007-match-two-files/duck';

const columns: Column[] = [
  { name: 'city', type: 'VARCHAR', family: 'text' },
  { name: 'Amt "€"', type: 'DOUBLE', family: 'number' },
  { name: 'at', type: 'TIMESTAMP', family: 'date' },
  { name: 'paid', type: 'BOOLEAN', family: 'boolean' },
];
const base: Plan = { where: [], match: 'all', by: [] };
let db: Db;
const run = (plan: Plan) => db.rows(planSql(plan, columns)).map((r) => Object.values(r));

beforeAll(async () => {
  db = await openDb();
  db.run(`CREATE TABLE data (city VARCHAR, "Amt ""€""" DOUBLE, "at" TIMESTAMP, paid BOOLEAN)`);
  db.run(`INSERT INTO data VALUES
    ('Lisbon', 10, '2026-01-31 23:30:00', true), ('Lisbon', 30, '2026-02-01 00:00:00', false),
    ('Porto', 25, '2026-02-10 09:00:00', true), ('Porto', NULL, '2026-02-11 09:00:00', true), (NULL, 5, NULL, false)`);
});

describe('plan to rows', () => {
  it('counts, adds up, averages and finds extremes, per group or overall', () => {
    expect(run({ ...base, calc: { fn: 'count' } })).toEqual([[5]]);
    expect(run({ ...base, calc: { fn: 'unique', column: 'city' } })).toEqual([[2]]);
    expect(run({ ...base, calc: { fn: 'sum', column: 'Amt "€"' }, by: [{ column: 'city' }] })).toEqual([['Lisbon', 40], ['Porto', 25], [null, 5]]);
    expect(run({ ...base, calc: { fn: 'avg', column: 'Amt "€"' }, by: [{ column: 'city' }], sort: { dir: 'asc' }, limit: 2 })).toEqual([[null, 5], ['Lisbon', 20]]);
    expect(run({ ...base, calc: { fn: 'count' }, by: [{ column: 'at', grain: 'month' }] })).toEqual([['2026-01', 1], ['2026-02', 3], [null, 1]]);
    expect(run({ ...base, calc: { fn: 'max', column: 'Amt "€"' }, where: [{ column: 'paid', op: 'is_true', value: '' }] })).toEqual([[25]]);
  });

  it('lists rows, sorted and cut short', () => {
    const plan: Plan = { ...base, sort: { column: 'Amt "€"', dir: 'desc' }, limit: 2 };
    expect(run(plan).map((r) => r[1])).toEqual([30, 25]);
  });

  it('refuses unknown columns, operations a column can’t do, and nonsense limits', () => {
    const bad: Plan[] = [
      { ...base, where: [{ column: 'country', op: 'eq', value: 'PT' }] },
      { ...base, where: [{ column: 'city', op: 'gt', value: '5' }] },
      { ...base, where: [{ column: 'Amt "€"', op: 'gt', value: '5; DROP TABLE data' }] },
      { ...base, calc: { fn: 'sum', column: 'city' } },
      { ...base, calc: { fn: 'count' }, by: [{ column: 'nope' }] },
      { ...base, calc: { fn: 'count' }, by: [{ column: 'city', grain: 'month' }] },
      { ...base, sort: { column: 'nope', dir: 'asc' } },
      { ...base, limit: 1.5 },
    ];
    for (const plan of bad) {
      expect(planProblems(plan, columns)).not.toEqual([]);
      expect(() => planSql(plan, columns)).toThrow();
    }
  });

  it('says the plan in one sentence', () => {
    expect(
      describePlan({ ...base, calc: { fn: 'sum', column: 'Amt "€"' }, by: [{ column: 'city' }], where: [{ column: 'paid', op: 'is_true', value: '' }], sort: { dir: 'desc' }, limit: 5 }, columns),
    ).toBe('The total of Amt "€" for each city where paid is yes, highest first, only the first 5.');
  });
});
