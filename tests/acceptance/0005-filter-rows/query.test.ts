// Acceptance tests for change 0005: the picker-to-SQL logic. Rows 1 to 5 of spec.md.
import { describe, expect, it } from 'vitest';
import {
  copySql,
  familyOf,
  flattenSelect,
  OPS,
  problemWith,
  whereSql,
  type Column,
} from '../../../src/filter/query';

const city: Column = { name: 'City', type: 'VARCHAR', family: 'text' };
const amount: Column = { name: 'Amount', type: 'DOUBLE', family: 'number' };
const day: Column = { name: 'Order date', type: 'DATE', family: 'date' };
const paid: Column = { name: 'Paid', type: 'BOOLEAN', family: 'boolean' };
const columns = [city, amount, day, paid];

describe('where clause', () => {
  it('escapes values and quotes column names', () => {
    const where = whereSql([{ column: 'City', op: 'eq', value: "O'Brien'; DROP TABLE data; --" }], columns, 'all');
    expect(where).toBe(`lower(CAST("City" AS VARCHAR)) = lower('O''Brien''; DROP TABLE data; --')`);
    const odd: Column = { name: 'a "b".c', type: 'VARCHAR', family: 'text' };
    expect(whereSql([{ column: 'a "b".c', op: 'not_empty', value: '' }], [odd], 'all')).toContain('"a ""b"".c"');
  });

  it('writes numbers and dates as typed literals', () => {
    expect(whereSql([{ column: 'Amount', op: 'gte', value: ' 5000 ' }], columns, 'all')).toBe('"Amount" >= 5000');
    expect(
      whereSql([{ column: 'Order date', op: 'between', value: '2026-01-01', value2: '2026-03-31' }], columns, 'all'),
    ).toBe(`"Order date" BETWEEN DATE '2026-01-01' AND DATE '2026-03-31'`);
  });

  it('matches text ignoring case, and splits "is one of" on commas', () => {
    expect(whereSql([{ column: 'City', op: 'contains', value: 'Town' }], columns, 'all')).toBe(
      `contains(lower(CAST("City" AS VARCHAR)), lower('Town'))`,
    );
    expect(whereSql([{ column: 'City', op: 'in', value: 'Durban, Cape Town,' }], columns, 'all')).toBe(
      `lower(CAST("City" AS VARCHAR)) IN (lower('Durban'), lower('Cape Town'))`,
    );
  });

  it('joins rows with AND or OR, and skips incomplete rows', () => {
    const rows = [
      { column: 'City', op: 'eq' as const, value: 'Durban' },
      { column: 'Amount', op: 'gt' as const, value: '' },
      { column: 'Paid', op: 'is_true' as const, value: '' },
    ];
    expect(whereSql(rows, columns, 'all')).toBe(
      `(lower(CAST("City" AS VARCHAR)) = lower('Durban'))\n  AND ("Paid" = TRUE)`,
    );
    expect(whereSql(rows, columns, 'any')).toContain('\n  OR ');
    expect(whereSql([], columns, 'all')).toBe('');
  });
});

describe('families and conditions', () => {
  it('maps DuckDB types to the four families', () => {
    expect(familyOf('BIGINT')).toBe('number');
    expect(familyOf('DECIMAL(18,2)')).toBe('number');
    expect(familyOf('DATE')).toBe('date');
    expect(familyOf('TIMESTAMP WITH TIME ZONE')).toBe('date');
    expect(familyOf('BOOLEAN')).toBe('boolean');
    expect(familyOf('VARCHAR')).toBe('text');
    expect(familyOf('VARCHAR[]')).toBe('text');
  });

  it('offers the conditions in spec item 11', () => {
    const ops = (f: keyof typeof OPS) => OPS[f].map((o) => o.op);
    expect(ops('text')).toEqual(['eq', 'neq', 'contains', 'not_contains', 'starts', 'ends', 'in', 'empty', 'not_empty']);
    expect(ops('number')).toEqual(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'not_empty']);
    expect(ops('date')).toEqual(['eq', 'before', 'after', 'between', 'empty', 'not_empty']);
    expect(ops('boolean')).toEqual(['is_true', 'is_false', 'empty']);
  });
});

describe('hints', () => {
  it('explains invalid numbers and dates', () => {
    expect(problemWith({ column: 'Amount', op: 'gt', value: '5k' }, amount)).toBe('Type a number');
    expect(problemWith({ column: 'Order date', op: 'eq', value: 'March' }, day)).toBe('Use a date like 2026-01-31');
    expect(problemWith({ column: 'City', op: 'empty', value: '' }, city)).toBeUndefined();
  });
});

describe('flatten', () => {
  it('turns nested objects into dotted columns, up to 3 levels, leaving lists alone', () => {
    const select = flattenSelect([
      { name: 'id', type: 'BIGINT' },
      { name: 'address', type: 'STRUCT(city VARCHAR, geo STRUCT(lat DOUBLE, "long name" DOUBLE))' },
      { name: 'tags', type: 'VARCHAR[]' },
      { name: 'a', type: 'STRUCT(b STRUCT(c STRUCT(d STRUCT(e INTEGER))))' },
    ]);
    expect(select).toEqual([
      '"id"',
      '"address"."city" AS "address.city"',
      '"address"."geo"."lat" AS "address.geo.lat"',
      '"address"."geo"."long name" AS "address.geo.long name"',
      '"tags"',
      '"a"."b"."c" AS "a.b.c"',
    ]);
  });

  it('returns undefined when there is nothing to flatten', () => {
    expect(flattenSelect([{ name: 'id', type: 'BIGINT' }])).toBeUndefined();
  });
});

describe('exports', () => {
  it('writes CSV with a header, and JSON Lines', () => {
    const csv = copySql('"Amount" > 5', 'csv', 'out.csv');
    expect(csv).toBe(`COPY (SELECT * FROM data WHERE "Amount" > 5) TO 'out.csv' (FORMAT csv, HEADER)`);
    expect(copySql('', 'json', 'out.jsonl')).toBe(`COPY (SELECT * FROM data) TO 'out.jsonl' (FORMAT json)`);
  });
});
