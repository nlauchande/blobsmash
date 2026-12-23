/**
 * The benchmark's data, as CSV files. A port of _data/groupby-datagen.R and
 * _data/join-datagen.R from github.com/duckdblabs/db-benchmark (commit in
 * queries.json), for the basic case: no missing values, not sorted.
 * Those scripts are MPL-2.0, and so is this file: https://mozilla.org/MPL/2.0/
 *
 * It draws the same random numbers in the same order as R does with
 * set.seed(108), so the 1e7 data has the reference's published checksums.
 *
 *   node bench/generate.ts groupby 1e7 <folder>
 *   node bench/generate.ts join 1e7 <folder>
 */
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { join as path } from 'node:path';
import { RRandom } from '#bench/rng';

export const SEED = 108;
export const K = 100;

type Column = { name: string; at: (row: number) => string | number };
export interface Table {
  name: string;
  rows: number;
  columns: Column[];
}

/** 1e7, not 10000000: how the reference names its files. */
export function sci(n: number): string {
  return n.toExponential().replace('+', '');
}

const pad = (n: number, width: number) => 'id' + String(n).padStart(width, '0');

/** G1_<n>_1e2_0_0: nine columns. */
export function groupbyTable(n: number, seed = SEED): Table {
  const r = new RRandom(seed);
  const id1 = r.sample(K, n);
  const id2 = r.sample(K, n);
  const id3 = r.sample(n / K, n);
  const id4 = r.sample(K, n);
  const id5 = r.sample(K, n);
  const id6 = r.sample(n / K, n);
  const v1 = r.sample(5, n);
  const v2 = r.sample(15, n);
  const v3 = r.values(n);
  return {
    name: `G1_${sci(n)}_1e2_0_0`,
    rows: n,
    columns: [
      { name: 'id1', at: (i) => pad(id1[i]!, 3) },
      { name: 'id2', at: (i) => pad(id2[i]!, 3) },
      { name: 'id3', at: (i) => pad(id3[i]!, 10) },
      { name: 'id4', at: (i) => id4[i]! },
      { name: 'id5', at: (i) => id5[i]! },
      { name: 'id6', at: (i) => id6[i]! },
      { name: 'v1', at: (i) => v1[i]! },
      { name: 'v2', at: (i) => v2[i]! },
      { name: 'v3', at: (i) => v3[i]! },
    ],
  };
}

/** Every key at least once, then random repeats up to `size`, shuffled. */
function sampleAll(r: RRandom, keys: Int32Array, size: number): Int32Array {
  const extra = r.sample(keys.length, size - keys.length);
  const all = new Int32Array(size);
  all.set(keys);
  for (let i = 0; i < extra.length; i++) all[keys.length + i] = keys[extra[i]! - 1]!;
  return r.shuffle(size).map((i) => all[i - 1]!);
}

/** 90% of the keys are in both tables, 10% only on the left, 10% only on the right. */
function splitKeys(r: RRandom, n: number) {
  const key = r.shuffle(Math.floor(n * 1.1));
  const both = Math.round(n * 0.9);
  const right = new Int32Array(n);
  right.set(key.subarray(0, both));
  right.set(key.subarray(n), both);
  return { left: key.slice(0, n), right };
}

function joinTable(name: string, ids: Int32Array[], value: string, values: Float64Array): Table {
  const keys = ids.map((id, c): Column => ({ name: `id${c + 1}`, at: (i) => id[i]! }));
  const labels = ids.map((id, c): Column => ({ name: `id${c + 4}`, at: (i) => `id${id[i]!}` }));
  return { name, rows: values.length, columns: [...keys, ...labels, { name: value, at: (i) => values[i]! }] };
}

/** Rows in the small, medium and big right-hand tables. */
export function joinSizes(n: number) {
  // The reference stops below 1e7 rows, where its small table (n / 1e6) can no longer
  // hold the 90/10/10 key split. Keeping 10 rows there is this repo's extension.
  return { small: Math.max(n / 1e6, 10), medium: n / 1e3, big: n };
}

export const joinNames = (n: number) => {
  const { small, medium, big } = joinSizes(n);
  return {
    x: `J1_${sci(n)}_NA_0_0`,
    small: `J1_${sci(n)}_${sci(small)}_0_0`,
    medium: `J1_${sci(n)}_${sci(medium)}_0_0`,
    big: `J1_${sci(n)}_${sci(big)}_0_0`,
  };
};

/** The left table, then small, medium and big, one at a time to save memory. */
export function* joinTables(n: number, seed = SEED): Generator<Table> {
  const r = new RRandom(seed);
  const size = joinSizes(n);
  const names = joinNames(n);
  const key1 = splitKeys(r, size.small);
  const key2 = splitKeys(r, size.medium);
  const key3 = splitKeys(r, size.big);
  const left = [key1, key2, key3].map((k) => sampleAll(r, k.left, n));
  yield joinTable(names.x, left, 'v1', r.values(n));
  const small = [sampleAll(r, key1.right, size.small)];
  yield joinTable(names.small, small, 'v2', r.values(size.small));
  const medium = [key1, key2].map((k) => sampleAll(r, k.right, size.medium));
  yield joinTable(names.medium, medium, 'v2', r.values(size.medium));
  const big = [key1, key2, key3].map((k) => sampleAll(r, k.right, n));
  yield joinTable(names.big, big, 'v2', r.values(n));
}

/** The table as CSV text, in pieces. */
export function* csv(table: Table): Generator<string> {
  yield table.columns.map((c) => c.name).join(',') + '\n';
  const columns = table.columns.map((c) => c.at);
  for (let start = 0; start < table.rows; start += 50_000) {
    let text = '';
    for (let i = start; i < Math.min(start + 50_000, table.rows); i++) {
      text += columns[0]!(i);
      for (let c = 1; c < columns.length; c++) text += ',' + columns[c]!(i);
      text += '\n';
    }
    yield text;
  }
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const [task, rows, folder] = process.argv.slice(2);
  const n = Number(rows);
  if (!folder || !['groupby', 'join'].includes(task!) || !(n >= 1e6)) {
    throw new Error('Usage: node bench/generate.ts groupby|join 1e6|1e7 <folder>');
  }
  mkdirSync(folder, { recursive: true });
  for (const table of task === 'groupby' ? [groupbyTable(n)] : joinTables(n)) {
    const file = path(folder, `${table.name}.csv`);
    const out = openSync(file, 'w');
    for (const text of csv(table)) writeSync(out, text);
    closeSync(out);
    console.log(`${file}: ${table.rows} rows`);
  }
}
