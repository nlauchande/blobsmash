/**
 * Finds the rows that don't fit the rest of their file, with a reason for each.
 *
 * Every column is guessed from the others with the trees of src/learn/. A row
 * is as odd as its worst miss, and that column is the reason. The rows are
 * split in two halves and each half is judged by trees that learned from the
 * other, so no row is judged by something that has seen it.
 *
 * Misses are compared as surprise: minus the log of how likely the value was.
 * - Categories: the trees give each value a chance.
 * - Numbers: a second set of trees learns how far off the guesses usually are
 *   for rows like this one, and a curve with fitted tails turns the miss into
 *   a chance. So a column that often jumps doesn't crowd out the others.
 *
 * No DOM and no worker here, so it runs in tests as it does in the browser.
 */
import { BinEncoder, type Binned, type BinnedFeature } from '../learn/encode';
import { takeRows, type Frame, type FrameColumn } from '../learn/frame';
import { seeded, shuffle } from '../learn/random';
import { fitTrees, loss, scoresPerRow, softmax, treeScores, type Objective, type TreeModel, type TreeOptions } from '../learn/trees';
import type { Reason } from './reason';

export { because, type Reason } from './reason';

/** A problem to show as it is. */
export class OddError extends Error {}

export const LEAST_ROWS = 100;
/** Trees learn from at most this many rows, fewer for wide files. Every row is judged. */
export const LEARN_ROWS = 50_000;
/** But always from this many, if there are. */
const LEARN_LEAST = 5_000;
/** Rows, times columns, times trees: what bounds the time it takes to learn. */
const LEARN_WORK = 1e9;
/** Each tree looks at about this many columns, picked at random, so wide files stay quick. */
const TREE_COLUMNS = 15;
/** The most trees for a whole file, and fewer for wide ones; past this every column gets fewer, bigger steps. */
const ALL_TREES = 6_000;
/** Longer lists of categories help judge other columns but aren't judged. */
export const MOST_VALUES = 50;
/** Numbers with this few different values (ratings, yes as 1) are judged like categories. */
const FEW_NUMBERS = 20;
/** The share of rows below which one of those values is hardly ever used. */
const SELDOM = 0.002;
/** A surprise above this "stands out": a value with a chance of about 1 in 160,000. */
export const STANDS_OUT = 6;
const SEED = 1;
/** Rows judged at a time: few enough for the processor's cache, which makes large files much quicker. */
const CHUNK = 4_096;
/** Rows looked at to see how sure of themselves the trees may be. */
const SOFTEN_ROWS = 50_000;

const MAIN: TreeOptions = { rounds: 80, learningRate: 0.2, leaves: 31, leafRows: 20, l2: 1, columnShare: 1, seed: SEED };
/** Training stops once rows it isn't learning from get no better for this many rounds. */
const PATIENCE = 6;
/** Columns guessed this much better than without clues are learned from in full. */
const WORTH_MORE = 0.1;
/** With many values there is a tree for each in every round, so there are fewer rounds and each counts for more. */
const MOST_TREES = 640;
function optionsFor(objective: Objective, columns: number, share = 1): TreeOptions {
  const rounds = Math.max(12, Math.round(share * Math.min(MAIN.rounds, MOST_TREES / scoresPerRow(objective))));
  return { ...MAIN, rounds, learningRate: Math.min(0.5, (MAIN.learningRate * MAIN.rounds) / rounds), columnShare: Math.min(1, TREE_COLUMNS / columns) };
}
const SPREAD: TreeOptions = { ...MAIN, rounds: 20, leafRows: 50 };

export interface Found {
  /** Every row, oddest first. */
  order: Int32Array;
  score: Float64Array;
  /** How many rows stand out. */
  standOut: number;
  reason(row: number): Reason | undefined;
  /** Columns that were judged, and how many rows the trees learned from. */
  judged: string[];
  learned: number;
}

/**
 * A value in over half of the cells often means "none": 0 for no discount, 999
 * for never. Those cells are taken as blanks, or every other value would look odd.
 */
function withoutFiller(values: Float64Array): Float64Array {
  const sorted = values.filter((v) => !Number.isNaN(v)).sort();
  // If one value fills over half, it is the middle one.
  const middle = sorted[sorted.length >> 1]!;
  let count = 0;
  for (const v of sorted) if (v === middle) count++;
  return count * 2 > sorted.length && new Set(sorted).size > FEW_NUMBERS ? values.map((v) => (v === middle ? NaN : v)) : values;
}

/** What to guess for one column. `y` is NaN where the cell is blank or can't be judged. */
type Goal = { y: Float64Array; objective: Objective; /** Turns a guess or a class back into a value. */ read: (y: number) => string | number; /** Judge only these values; all are learned from. */ only?: Set<number> };

function goalsOf(column: FrameColumn): Goal[] {
  if (column.kind === 'date') return [];
  if (column.kind === 'category') {
    const { codes, levels } = column;
    if (levels.length < 2 || levels.length > MOST_VALUES) return [];
    return [{ y: Float64Array.from(codes, (code) => (code < 0 ? NaN : code)), objective: { task: 'classification', classes: levels.length }, read: (k) => levels[k]! }];
  }
  const values = withoutFiller(column.values);
  const distinct = new Set<number>();
  for (const v of values) {
    if (!Number.isNaN(v)) distinct.add(v);
    if (distinct.size > FEW_NUMBERS) break;
  }
  if (distinct.size < 2) return [];
  const goals: Goal[] = [];
  let only: Set<number> | undefined;
  if (distinct.size <= FEW_NUMBERS) {
    const levels = [...distinct].sort((a, b) => a - b);
    const place = new Map(levels.map((v, i) => [v, i]));
    goals.push({ y: values.map((v) => place.get(v) ?? NaN), objective: { task: 'classification', classes: levels.length }, read: (k) => levels[k]! });
    if (distinct.size < 3) return goals;
    // As one of a few values, 5,000 is no odder than 510. A value hardly ever used is also judged by its size.
    const counts = new Map<number, number>();
    for (const v of values) if (!Number.isNaN(v)) counts.set(v, (counts.get(v) ?? 0) + 1);
    only = new Set(levels.filter((v) => counts.get(v)! <= Math.max(2, values.length * SELDOM)));
    if (only.size === 0) return goals;
  }
  // Amounts are compared by ratio: 42 and 4,200 are as far from 420.
  const ratio = values.every((v) => !(v <= 0));
  goals.push({ y: ratio ? values.map(Math.log) : values, objective: { task: 'regression' }, read: ratio ? Math.exp : (v) => v, only });
  return goals;
}

/** Rows as the trees of one half see them, without the column being guessed. */
function without(column: number, features: BinnedFeature[], binned: Binned): { features: BinnedFeature[]; binned: Binned } {
  const keep = features.flatMap((f, i) => (f.column === column ? [] : [i]));
  return { features: keep.map((i) => features[i]!), binned: { rows: binned.rows, bins: keep.map((i) => binned.bins[i]!) } };
}

const pick = (binned: Binned, rows: Int32Array): Binned => ({ rows: rows.length, bins: binned.bins.map((b) => Uint8Array.from(rows, (row) => b[row]!)) });

/** A bell curve with heavier tails (Student's t): how wide, and how heavy, fitted to real misses. */
interface Curve {
  width: number;
  tails: number;
}

function fitCurve(z: Float64Array): Curve {
  let best: Curve = { width: 1, tails: 1000 };
  let bestFit = -Infinity;
  for (const tails of [2, 3, 5, 10, 30, 1000]) {
    // The best width for these tails, by repeated reweighting.
    let square = 1;
    for (let step = 0; step < 15; step++) {
      let sum = 0;
      for (const v of z) sum += (v * v * (tails + 1)) / (tails + (v * v) / square);
      square = Math.max(sum / z.length, 1e-12);
    }
    let fit = z.length * (PEAK[tails]! - 0.5 * Math.log(square));
    for (const v of z) fit -= ((tails + 1) / 2) * Math.log1p((v * v) / square / tails);
    if (fit > bestFit) {
      bestFit = fit;
      best = { width: Math.sqrt(square), tails };
    }
  }
  return best;
}
/** The log height of each curve's peak, which the comparison of fits needs. */
const PEAK: Record<number, number> = { 2: -1.0397, 3: -1.0008, 5: -0.9686, 10: -0.9437, 30: -0.9273, 1000: -0.9192 };

/** The divisor that makes the trees' scores honest: sure of themselves only as often as they are right. */
function soften(scores: Float64Array, y: Float64Array, objective: Objective): number {
  let best = 1;
  let least = Infinity;
  for (const by of [1, 1.2, 1.5, 2, 2.5, 3, 4]) {
    const now = loss(scores.map((s) => s / by), y, objective);
    if (now < least) [least, best] = [now, by];
  }
  return best;
}

const surprise = (z: number, { width, tails }: Curve) => ((tails + 1) / 2) * Math.log1p((z / width) ** 2 / tails);

export function findOdd(frame: Frame, onProgress: (done: number, stage: string) => void = () => {}): Found {
  const { rows, columns } = frame;
  if (rows < LEAST_ROWS) throw new OddError(`It takes at least ${LEAST_ROWS} rows to tell what is usual.`);
  if (columns.length < 2) throw new OddError('It takes at least two columns, so one can be checked against the other.');
  const goals = columns.flatMap((column, at) => {
    return goalsOf(column).map((goal) => ({ at, ...goal }));
  });
  if (goals.length === 0) throw new OddError(`There is nothing to check here: it takes a column of numbers, or one with at most ${MOST_VALUES} different values.`);

  const random = seeded(SEED);
  /** Which half a row is in, and which quarter, for learning how far off the guesses are. */
  const half = new Uint8Array(rows);
  const part = new Uint8Array(rows);
  for (let i = 0; i < rows; i++) {
    half[i] = random() < 0.5 ? 0 : 1;
    part[i] = random() < 0.5 ? 0 : 1;
  }
  const everyRow = Int32Array.from({ length: rows }, (_, i) => i);
  const treesAt = (share: number) => goals.reduce((sum, { objective }) => sum + optionsFor(objective, columns.length, share).rounds * scoresPerRow(objective), 0);
  const share = Math.min(1, (ALL_TREES * Math.min(1, TREE_COLUMNS / columns.length)) / treesAt(1));
  const trees = treesAt(share);
  const most = Math.min(LEARN_ROWS, Math.max(LEARN_LEAST, Math.floor(LEARN_WORK / (Math.min(columns.length, TREE_COLUMNS) * trees))));
  const sample = rows > most ? shuffle(everyRow.slice(), random).slice(0, most).sort() : everyRow;

  // Low enough that any judged cell beats it, so a row's worst miss is always known.
  const score = new Float64Array(rows).fill(-1e9);
  const worst = new Int16Array(rows).fill(-1);
  const usual = new Float64Array(rows);
  const keep = (row: number, value: number, goal: number, guess: number) => {
    if (value <= score[row]!) return;
    score[row] = value;
    worst[row] = goal;
    usual[row] = guess;
  };

  const steps = goals.length * 2;
  let step = 0;
  const tell = (share = 0) => onProgress((step + share) / steps, `Checking “${columns[goals[Math.min(step >> 1, goals.length - 1)]!.at]!.name}”`);

  const halves = [0, 1].map((h) => {
    const learn = sample.filter((i) => half[i] === h);
    const encoder = BinEncoder.fit(takeRows(frame, learn));
    return { h, encoder, learn };
  });
  // One byte per cell, for each half.
  const seen = halves.map(({ encoder }) => encoder.encode(frame));

  goals.forEach(({ at, y, objective, only }, goal) => {
    for (const { h, encoder, learn } of halves) {
      tell();
      const { features, binned } = without(at, encoder.features, seen[h]!);
      const has = (i: number) => !Number.isNaN(y[i]!);
      const from = learn.filter(has);
      const judge = everyRow.filter((i) => half[i] !== h && has(i));
      if (from.length < 20 || judge.length === 0) { step++; continue; }
      const grow = (ids: Int32Array, target: Float64Array): TreeModel => fitTrees(pick(binned, ids), features, target, { task: 'regression' }, SPREAD).model;
      const answers = (ids: Int32Array) => Float64Array.from(ids, (i) => y[i]!);
      const [fit, watch] = [from.filter((_, j) => j % 5 !== 4), from.filter((_, j) => j % 5 === 4)];
      const options = optionsFor(objective, columns.length, share);
      const first = fitTrees(
        pick(binned, fit), features, answers(fit), objective, options,
        { binned: pick(binned, watch), y: answers(watch), patience: PATIENCE },
        (round) => round % 8 === 0 && tell((0.7 * round) / options.rounds),
      );
      const flat = loss(new Float64Array(watch.length * first.model.scores).map((_, i) => first.model.start[i % first.model.scores]!), answers(watch), objective);
      const gain = 1 - first.bestLoss / flat;
      // Stopping early gives the best average guess, but where a column can be guessed well, going on
      // makes the trees surer of the clear cases, and that is what sets a mistake apart.
      const model = gain > WORTH_MORE && first.bestRound < options.rounds ? fitTrees(pick(binned, from), features, answers(from), objective, options).model : first.model;

      if (objective.task === 'classification') {
        const k = objective.classes;
        const row = new Float64Array(k);
        const wide = k === 2 ? 1 : k;
        const common = new Float64Array(k);
        for (const i of from) common[y[i]!]! += 1 / from.length;
        // How much to soften the chances, measured on rows the trees haven't seen.
        const check = judge.length > SOFTEN_ROWS ? judge.filter((_, j) => j % Math.ceil(judge.length / SOFTEN_ROWS) === 0) : judge;
        const soft = soften(treeScores(model, features, pick(binned, check)), answers(check), objective);
        for (let start = 0; start < judge.length; start += CHUNK) {
          const ids = judge.subarray(start, start + CHUNK);
          const scores = treeScores(model, features, pick(binned, ids));
          for (let j = 0; j < ids.length; j++) {
            if (k === 2) {
              row[1] = 1 / (1 + Math.exp(-scores[j]! / soft));
              row[0] = 1 - row[1];
            } else {
              for (let c = 0; c < k; c++) row[c] = scores[j * wide + c]! / soft;
              softmax(row);
            }
            const real = y[ids[j]!]!;
            let likely = 0;
            for (let c = 1; c < k; c++) if (row[c]! > row[likely]!) likely = c;
            if (likely !== real) keep(ids[j]!, Math.log((common[real]! + 1 / k) / 2 / (row[real]! + 1e-12)), goal, likely);
          }
        }
      } else {
        const guess = new Float64Array(judge.length);
        for (let start = 0; start < judge.length; start += CHUNK) {
          guess.set(treeScores(model, features, pick(binned, judge.subarray(start, start + CHUNK))), start);
        }
        const miss = Float64Array.from(judge, (i, j) => Math.abs(y[i]! - guess[j]!));
        const sorted = answers(from).sort();
        const range = (sorted[Math.floor(sorted.length * 0.995)]! - sorted[Math.floor(sorted.length * 0.005)]!) * 1.5 || 1;
        // Columns that are often guessed exactly must not make a tiny miss look large.
        const floor = (miss.reduce((a, b) => a + b, 0) / miss.length) * 0.05 + 1e-12;
        const sampled = new Uint8Array(rows);
        for (const i of sample) sampled[i] = 1;
        for (const q of [0, 1]) {
          const learnt = Int32Array.from(judge.keys()).filter((j) => part[judge[j]!] === q && sampled[judge[j]!]);
          const other = Int32Array.from(judge.keys()).filter((j) => part[judge[j]!] !== q);
          if (learnt.length === 0) continue;
          const spread = grow(learnt.map((j) => judge[j]!), Float64Array.from(learnt, (j) => Math.log(miss[j]! + floor)));
          const z = new Float64Array(other.length);
          const size = new Float64Array(other.length);
          for (let start = 0; start < other.length; start += CHUNK) {
            const ids = other.subarray(start, start + CHUNK);
            const scores = treeScores(spread, features, pick(binned, ids.map((j) => judge[j]!)));
            for (let m = 0; m < ids.length; m++) {
              size[start + m] = Math.exp(scores[m]!);
              z[start + m] = miss[ids[m]!]! / size[start + m]!;
            }
          }
          const curve = fitCurve(z);
          for (let m = 0; m < other.length; m++) {
            const row = judge[other[m]!]!;
            if (only && !only.has((columns[at] as { values: Float64Array }).values[row]!)) continue;
            keep(row, surprise(z[m]!, curve) - PEAK[curve.tails]! + Math.log((size[m]! * curve.width) / range), goal, guess[other[m]!]!);
          }
        }
      }
      step++;
    }
  });

  const order = everyRow.slice().sort((a, b) => score[b]! - score[a]! || a - b);
  let standOut = 0;
  for (const s of score) if (s > STANDS_OUT) standOut++;
  return {
    order, score, standOut,
    judged: [...new Set(goals.map((g) => columns[g.at]!.name))],
    learned: sample.length,
    reason(row) {
      const goal = goals[worst[row]!];
      if (!goal) return undefined;
      const column = columns[goal.at]!;
      return {
        column: column.name,
        value: column.kind === 'category' ? column.levels[column.codes[row]!]! : column.values[row]!,
        usual: goal.read(usual[row]!),
      };
    },
  };
}
