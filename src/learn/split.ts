/** Which rows a model learns from and which it is tested on. Seeded, so a run can be repeated. */
import { seeded, shuffle } from './random';

export interface Split {
  train: Int32Array;
  test: Int32Array;
}

/**
 * Deals rows into `folds` piles that all have the same mix of answers.
 * `strata` gives each row's group; groups are shuffled, then dealt out in turn,
 * so a group with at least `folds` rows appears in every pile.
 */
export function stratifiedFolds(strata: ArrayLike<number>, rows: Int32Array, folds: number, seed: number): Uint8Array {
  const random = seeded(seed);
  const order = shuffle(rows.slice().map((_, i) => i), random);
  const byGroup = new Map<number, number[]>();
  for (const i of order) {
    const group = strata[rows[i]!]!;
    const list = byGroup.get(group);
    if (list) list.push(i);
    else byGroup.set(group, [i]);
  }
  const fold = new Uint8Array(rows.length);
  let next = 0;
  // Groups are dealt in a fixed order, carrying on where the last one stopped so piles stay the same size.
  for (const group of [...byGroup.keys()].sort((a, b) => a - b)) {
    for (const i of byGroup.get(group)!) fold[i] = next++ % folds;
  }
  return fold;
}

/**
 * Holds back `share` of the rows for testing, with the same mix of answers in
 * both parts. A group too small to share goes to training: the model can't be
 * tested on an answer it has never seen.
 */
export function holdOut(strata: ArrayLike<number>, rows: Int32Array, share: number, seed: number): Split {
  const random = seeded(seed);
  const byGroup = new Map<number, number[]>();
  for (const row of shuffle(rows.slice(), random)) {
    const list = byGroup.get(strata[row]!);
    if (list) list.push(row);
    else byGroup.set(strata[row]!, [row]);
  }
  const train: number[] = [];
  const test: number[] = [];
  let owed = 0;
  for (const group of [...byGroup.keys()].sort((a, b) => a - b)) {
    const list = byGroup.get(group)!;
    // Carry the rounding over from group to group, so many small groups still add up to `share`.
    owed += list.length * share;
    const n = Math.min(Math.max(0, Math.round(owed)), list.length - 1);
    owed -= n;
    for (let i = 0; i < list.length; i++) (i < n ? test : train).push(list[i]!);
  }
  return { train: shuffle(Int32Array.from(train), random), test: Int32Array.from(test).sort() };
}

/** For numbers: ten equal-sized groups from low to high, so both parts cover the whole range. */
export function quantileStrata(values: Float64Array, groups = 10): Int32Array {
  const order = Array.from(values.keys()).sort((a, b) => values[a]! - values[b]! || a - b);
  const strata = new Int32Array(values.length);
  order.forEach((row, rank) => (strata[row] = Math.floor((rank * groups) / values.length)));
  return strata;
}
