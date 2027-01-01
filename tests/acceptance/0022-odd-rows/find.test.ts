// Acceptance tests for change 0022: finding odd rows and saying why. Rows 1 to 6 of spec.md.
import { describe, expect, it } from 'vitest';
import { because, findOdd } from '../../../src/odd/find';
import { category, numbers } from '../0011-local-ml/helpers';
import { payments } from './helpers';

describe('odd rows', () => {
  it('most of the 100 oddest rows are the planted mistakes, and the reason names the right column', () => {
    const { frame, planted } = payments(20_000, 100, 7);
    const found = findOdd(frame);
    const top = [...found.order.slice(0, 100)];
    const hits = top.filter((row) => planted.has(row));
    expect(hits.length).toBeGreaterThanOrEqual(75);
    for (const kind of ['amount', 'category'] as const) {
      const all = [...planted].filter(([, k]) => k === kind).length;
      expect(hits.filter((row) => planted.get(row) === kind).length / all, kind).toBeGreaterThan(0.65);
    }
    const named = hits.filter((row) => found.reason(row)!.column === planted.get(row));
    expect(named.length / hits.length).toBeGreaterThan(0.9);
  }, 60_000);

  it('a clean file has few rows that stand out', () => {
    const { frame } = payments(10_000, 0, 8);
    expect(findOdd(frame).standOut).toBeLessThanOrEqual(30);
  }, 60_000);

  it('the same file gives the same order, and every row is in it once', () => {
    const { frame } = payments(2000, 10, 9);
    const [a, b] = [findOdd(frame), findOdd(frame)];
    expect([...b.order]).toEqual([...a.order]);
    expect(new Set(a.order).size).toBe(2000);
  }, 60_000);

  it('blanks are never the reason, and a file with blanks still works', () => {
    const { frame } = payments(3000, 0, 10);
    const amount = frame.columns[3]!;
    if (amount.kind === 'category') throw new Error('wrong column');
    for (let row = 0; row < 3000; row += 10) amount.values[row] = NaN;
    const found = findOdd(frame);
    for (let row = 0; row < 3000; row += 10) expect(found.reason(row)?.column).not.toBe('amount');
  }, 60_000);

  it('says when there is nothing to compare: too few rows, or one column', () => {
    expect(() => findOdd(payments(20, 0, 1).frame)).toThrow(/at least 100 rows/);
    expect(() => findOdd({ rows: 200, columns: [numbers('x', Array.from({ length: 200 }, (_, i) => i))] })).toThrow(/two columns/);
  });
});

describe('reasons, in words', () => {
  const format = (value: number) => value.toLocaleString('en-US');

  it('a number gives its value and what similar rows hold', () => {
    expect(because({ column: 'amount', value: 4200, usual: 420 }, format)).toBe('“amount” is 4,200. Rows like this are usually around 420.');
  });

  it('a category gives its value and the usual one', () => {
    expect(because({ column: 'category', value: 'Fuel', usual: 'Rent' }, format)).toBe('“category” is “Fuel”. Rows like this usually say “Rent”.');
    const frame = { rows: 400, columns: [category('town', Array.from({ length: 400 }, (_, i) => (i % 2 ? 'Paarl' : 'Durban'))), category('code', Array.from({ length: 400 }, (_, i) => (i === 11 ? 'D' : i % 2 ? 'P' : 'D')))] };
    const found = findOdd(frame);
    expect(found.order[0]).toBe(11);
    expect(found.reason(11)!.value).not.toBe(found.reason(11)!.usual);
  }, 60_000);
});
