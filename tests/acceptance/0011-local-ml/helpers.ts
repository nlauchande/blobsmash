// Small made-up tables for the acceptance tests of change 0011. Not a test file itself.
import type { Frame } from '../../../src/learn/frame';
import { seeded } from '../../../src/learn/random';
import type { ColumnStats } from '../../../src/learn/sql';

export function category(name: string, values: (string | null)[]): Frame['columns'][number] {
  const levels = [...new Set(values.filter((v): v is string => v !== null))];
  return { name, kind: 'category', levels, codes: Int32Array.from(values, (v) => (v === null ? -1 : levels.indexOf(v))) };
}

export const numbers = (name: string, values: number[], kind: 'number' | 'date' = 'number'): Frame['columns'][number] => ({ name, kind, values: Float64Array.from(values) });

/** Loans: refused when income is low, more so in Durban. `noise` columns say nothing. */
export function loans(rows: number, seed = 1): Frame {
  const random = seeded(seed);
  const income = Array.from({ length: rows }, () => 1000 + random() * 9000);
  const town = Array.from({ length: rows }, () => ['Cape Town', 'Durban', 'Paarl'][Math.floor(random() * 3)]!);
  const answer = income.map((v, i) => (v + (town[i] === 'Durban' ? -3000 : 0) + (random() - 0.5) * 2000 > 4500 ? 'paid' : 'default'));
  return {
    rows,
    columns: [category('outcome', answer), numbers('income', income), category('town', town), numbers('noise', income.map(() => random()))],
  };
}

export const stats = (over: Partial<ColumnStats> & { name: string }): ColumnStats => ({
  type: 'VARCHAR', family: 'text', rows: 1000, filled: 1000, distinct: 5, length: 6, words: 1, numeric: 0, leadingZeros: false, whole: false, range: 0, ...over,
});
