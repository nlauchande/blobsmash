// Acceptance tests for change 0024: a badly wrong number in a column with few different values. Rows 1 to 3 of spec.md.
import { describe, expect, it } from 'vitest';
import type { Frame } from '../../../src/learn/frame';
import { seeded } from '../../../src/learn/random';
import { findOdd } from '../../../src/odd/find';
import { category, numbers } from '../0011-local-ml/helpers';

const PRICES = [40, 55, 80, 120, 150, 210, 260, 300, 420, 500, 640, 750];
const ROW = 77;

/** Each item has one of 12 prices; one row in ten has the next item's. */
function priceList(rows: number, seed: number, times = 1): { frame: Frame; right: number } {
  const random = seeded(seed);
  const item = Array.from({ length: rows }, () => Math.floor(random() * 12));
  const price = item.map((i) => PRICES[random() < 0.9 ? i : (i + 1) % 12]!);
  const right = PRICES[item[ROW]!]!;
  if (times !== 1) price[ROW] = right * times;
  return { frame: { rows, columns: [category('item', item.map((i) => `item ${i}`)), numbers('price', price)] }, right };
}

function ratings(rows: number, seed: number, wrong?: number): Frame {
  const random = seeded(seed);
  const team = Array.from({ length: rows }, () => Math.floor(random() * 4));
  const stars = team.map((t) => Math.min(5, Math.max(1, Math.round(t + 1.5 + 2 * (random() - 0.5)))));
  if (wrong) stars[ROW] = wrong;
  return { rows, columns: [category('team', team.map((t) => `team ${t}`)), numbers('stars', stars)] };
}

describe.each([200, 600, 5000])('a column with few different numbers, %i rows', (rows) => {
  it.each([1, 2, 3])('one wrong price comes first and stands out (file %i)', (seed) => {
    for (const times of [10, 0.1]) {
      const { frame, right } = priceList(rows, seed, times);
      const found = findOdd(frame);
      expect(found.order[0]).toBe(ROW);
      expect(found.standOut).toBeGreaterThanOrEqual(1);
      const reason = found.reason(ROW)!;
      expect(reason.column).toBe('price');
      expect(Math.abs(Number(reason.usual) / right - 1)).toBeLessThan(0.15);
    }
  }, 60_000);

  it.each([1, 2, 3])('so does one impossible rating (file %i)', (seed) => {
    const found = findOdd(ratings(rows, seed, 55));
    expect(found.order[0]).toBe(ROW);
    expect(found.standOut).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it.each([1, 2, 3])('without a mistake, hardly any row stands out (file %i)', (seed) => {
    expect(findOdd(priceList(rows, seed).frame).standOut).toBeLessThanOrEqual(2);
    expect(findOdd(ratings(rows, seed)).standOut).toBeLessThanOrEqual(2);
  }, 60_000);
});
