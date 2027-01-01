import { describe, expect, it } from 'vitest';
import { frameFromCsv, type ColumnSpec } from '../src/learn/frame';
import { seeded } from '../src/learn/random';
import { findOdd } from '../src/odd/find';
import { Gather } from '../src/odd/gather';
import { inWords } from '../src/odd/reason';
import { listedSql, markedSql } from '../src/odd/sql';

describe('Gather', () => {
  it('puts slices back together, with one numbering for the categories', () => {
    const specs: ColumnSpec[] = [{ name: 'n', kind: 'number' }, { name: 'town', kind: 'category' }];
    const gather = new Gather();
    gather.add(frameFromCsv('n,town\n1,Durban\n,Paarl\n', specs));
    gather.add(frameFromCsv('n,town\n3,Paarl\n4,\n5,Beira\n', specs));
    const { rows, columns } = gather.finish();
    expect(rows).toBe(5);
    expect(columns[0]).toEqual({ name: 'n', kind: 'number', values: Float64Array.from([1, NaN, 3, 4, 5]) });
    expect(columns[1]).toEqual({ name: 'town', kind: 'category', codes: Int32Array.from([0, 1, 1, -1, 2]), levels: ['Durban', 'Paarl', 'Beira'] });
  });
});

describe('inWords', () => {
  const say = (value: number, usual: number, reading: 'number' | 'time' = 'number') => inWords({ column: 'x', value, usual }, reading);
  it('gives the value in full and rounds the usual one', () => {
    expect(say(42.75, 419.87654)).toMatch(/is 42.75\. .* around 419.9\.$/);
    expect(say(1995, 1962.337)).toMatch(/is 1995\. .* around 1962\.$/);
    expect(say(3, 1.25)).toMatch(/is 3\. .* around 1.25\.$/);
  });
  it('writes a time of day as one', () => {
    expect(say(3 * 3600, 13.5 * 3600, 'time')).toBe('“x” is 03:00. Rows like this are usually around 13:30.');
  });
});

describe('findOdd', () => {
  it('takes a value in over half the cells as none, so the others are not all odd', () => {
    const random = seeded(3);
    const rows = 2000;
    const discount = Float64Array.from({ length: rows }, () => (random() < 0.9 ? 0 : 5 + Math.round(random() * 400) / 10));
    const price = Float64Array.from({ length: rows }, () => 100 + random() * 50);
    const found = findOdd({ rows, columns: [{ name: 'discount', kind: 'number', values: discount }, { name: 'price', kind: 'number', values: price }] });
    expect(found.standOut).toBeLessThan(5);
  });
});

describe('the marked rows', () => {
  it('keeps names already in the file apart from the added ones', () => {
    const names = ['a', 'Odd: why'];
    expect(markedSql('data', 'marks', 'odd_all', names)).toContain('AS "odd: rank", NULLIF(CAST(m.why AS VARCHAR), \'\') AS "odd: why (2)"');
    expect(listedSql('odd_all', 'odd_listed', ['odd: rank'], 100)).toContain('WHERE "odd: rank (2)" <= 100 ORDER BY "odd: rank (2)"');
  });
});
