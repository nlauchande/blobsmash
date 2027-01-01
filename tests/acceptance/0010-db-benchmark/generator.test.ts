import { describe, expect, it } from 'vitest';
import { csv, groupbyTable, joinNames, joinTables, sci, type Table } from '../../../bench/generate';
import { RRandom } from '../../../bench/rng';

const text = (table: Table) => [...csv(table)].join('');
const column = (table: Table, name: string) => {
  const { at } = table.columns.find((c) => c.name === name)!;
  return Array.from({ length: table.rows }, (_, i) => at(i));
};

describe('the random numbers', () => {
  it('draws the same numbers as R', () => {
    // What R 3.6 and later prints for these seeds.
    const r = new RRandom(42);
    const runif = Array.from({ length: 5 }, () => Number(r.unif().toFixed(7)));
    expect(runif).toEqual([0.914806, 0.9370754, 0.2861395, 0.8304476, 0.6417455]);
    expect([...new RRandom(42).shuffle(10)]).toEqual([1, 5, 10, 8, 2, 4, 6, 9, 7, 3]);
    expect([...new RRandom(123).shuffle(10)]).toEqual([3, 10, 2, 8, 6, 9, 1, 7, 5, 4]);
  });

  it('makes the same data twice', () => {
    expect(text(groupbyTable(10_000))).toBe(text(groupbyTable(10_000)));
    expect([...joinTables(10_000)].map(text)).toEqual([...joinTables(10_000)].map(text));
    expect(text(groupbyTable(10_000, 1))).not.toBe(text(groupbyTable(10_000)));
  });
});

describe('the tables', () => {
  it('groupby columns have the reference’s names, shapes and ranges', () => {
    const table = groupbyTable(100_000);
    const lines = text(table).trimEnd().split('\n');
    expect(table.name).toBe('G1_1e5_1e2_0_0');
    expect(lines).toHaveLength(100_001);
    expect(lines[0]).toBe('id1,id2,id3,id4,id5,id6,v1,v2,v3');
    expect(lines[1]).toMatch(/^id\d{3},id\d{3},id\d{10},\d+,\d+,\d+,[1-5],\d+,\d+(\.\d{1,6})?$/);
    const groups = { id1: 100, id2: 100, id3: 1000, id4: 100, id5: 100, id6: 1000, v1: 5, v2: 15 };
    for (const [name, count] of Object.entries(groups)) {
      expect(new Set(column(table, name)).size, name).toBe(count);
    }
    const v3 = column(table, 'v3') as number[];
    expect(v3.every((v) => v >= 0 && v <= 100)).toBe(true);
    expect(v3.reduce((a, b) => a + b) / v3.length).toBeCloseTo(50, 0);
  });

  it('join keys are 90% shared, with 10% on each side only', () => {
    const [x, small, medium, big] = [...joinTables(100_000)] as [Table, Table, Table, Table];
    expect([x, small, medium, big].map((t) => t.rows)).toEqual([100_000, 10, 100, 100_000]);
    expect(x.columns.map((c) => c.name)).toEqual(['id1', 'id2', 'id3', 'id4', 'id5', 'id6', 'v1']);
    expect(small.columns.map((c) => c.name)).toEqual(['id1', 'id4', 'v2']);
    expect(medium.columns.map((c) => c.name)).toEqual(['id1', 'id2', 'id4', 'id5', 'v2']);
    expect(big.columns.map((c) => c.name)).toEqual(['id1', 'id2', 'id3', 'id4', 'id5', 'id6', 'v2']);
    for (const [other, key] of [[small, 'id1'], [medium, 'id2'], [big, 'id3']] as const) {
      const left = new Set(column(x, key));
      const right = new Set(column(other, key));
      expect(right.size, `${key} is unique on the right`).toBe(other.rows);
      expect(left.size).toBe(other.rows);
      expect([...left].filter((k) => right.has(k))).toHaveLength(other.rows * 0.9);
    }
    // The text ids repeat the number ids.
    expect(column(big, 'id6')).toEqual(column(big, 'id3').map((id) => `id${id}`));
  });

  it('files are named as in the reference', () => {
    expect(sci(1e7)).toBe('1e7');
    expect(joinNames(1e7)).toEqual({
      x: 'J1_1e7_NA_0_0',
      small: 'J1_1e7_1e1_0_0',
      medium: 'J1_1e7_1e4_0_0',
      big: 'J1_1e7_1e7_0_0',
    });
  });
});
