import { describe, expect, it } from 'vitest';
import { conditionSql, displaySql, familyOf, problemWith, whereSql, type Column } from '../src/filter/query';

const city: Column = { name: 'City', type: 'VARCHAR', family: 'text' };
const amount: Column = { name: 'Amount', type: 'DOUBLE', family: 'number' };
const day: Column = { name: 'Order date', type: 'DATE', family: 'date' };
const columns = [city, amount, day];

describe('familyOf', () => {
  it('groups DuckDB types', () => {
    expect(familyOf('BIGINT')).toBe('number');
    expect(familyOf('DECIMAL(18,2)')).toBe('number');
    expect(familyOf('TIMESTAMP WITH TIME ZONE')).toBe('date');
    expect(familyOf('BOOLEAN')).toBe('boolean');
    expect(familyOf('VARCHAR')).toBe('text');
  });
});

describe('conditionSql', () => {
  it('escapes quotes in values and column names', () => {
    expect(conditionSql({ column: 'City', op: 'eq', value: "O'Brien" }, city)).toBe(
      `lower(CAST("City" AS VARCHAR)) = lower('O''Brien')`,
    );
    const odd: Column = { name: 'a"b', type: 'VARCHAR', family: 'text' };
    expect(conditionSql({ column: 'a"b', op: 'empty', value: '' }, odd)).toContain('"a""b"');
  });

  it('writes numbers and dates as typed literals', () => {
    expect(conditionSql({ column: 'Amount', op: 'gte', value: ' 5000 ' }, amount)).toBe('"Amount" >= 5000');
    expect(conditionSql({ column: 'Order date', op: 'between', value: '2026-01-01', value2: '2026-03-31' }, day)).toBe(
      `"Order date" BETWEEN DATE '2026-01-01' AND DATE '2026-03-31'`,
    );
  });

  it('splits "is one of" on commas', () => {
    expect(conditionSql({ column: 'City', op: 'in', value: 'Durban, Cape Town,' }, city)).toBe(
      `lower(CAST("City" AS VARCHAR)) IN (lower('Durban'), lower('Cape Town'))`,
    );
  });
});

describe('problemWith', () => {
  it('rejects values that are not numbers or dates', () => {
    expect(problemWith({ column: 'Amount', op: 'gt', value: '5k' }, amount)).toBe('Type a number');
    expect(problemWith({ column: 'Order date', op: 'eq', value: 'March' }, day)).toMatch(/date/);
    expect(problemWith({ column: 'City', op: 'empty', value: '' }, city)).toBeUndefined();
  });
});

describe('whereSql', () => {
  it('skips incomplete rows and joins the rest', () => {
    const where = whereSql(
      [
        { column: 'City', op: 'eq', value: 'Durban' },
        { column: 'Amount', op: 'gt', value: '' },
        { column: 'Amount', op: 'gt', value: '10' },
      ],
      columns,
      'any',
    );
    expect(where).toBe(`(lower(CAST("City" AS VARCHAR)) = lower('Durban'))\n  OR ("Amount" > 10)`);
    expect(whereSql([], columns, 'all')).toBe('');
  });

  it('shows the query against the file name', () => {
    expect(displaySql("q3's.csv", '')).toBe(`SELECT *\nFROM 'q3''s.csv';`);
  });
});
