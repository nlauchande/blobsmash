/**
 * Trains a model on a table and tests it on rows it never saw.
 *
 * 1. A fifth of the rows is held back, with the same mix of answers.
 * 2. On the rest only, a few kinds of model are compared by cross-validation:
 *    boosted trees and a straight-line model. Everything that looks at the data
 *    (cut points, categories, middle values, when to stop) is fitted inside
 *    each fold, so nothing about a row leaks into the guess made for it.
 * 3. The winner is trained on all the training rows, then scored once on the
 *    rows held back. That same model is the one that makes predictions.
 *
 * No DOM and no worker here, so it runs in tests as it does in the browser.
 */
import { BinEncoder, LinearEncoder } from './encode';
import { columnNamed, take, takeRows, type Frame, type FrameColumn } from './frame';
import { LEAST_ROWS, MOST_CLASSES, SEED, TEST_SHARE, type Task } from './limits';
import { fitLinear, linearScores, type LinearModel } from './linear';
import { classificationReport, regressionReport, type Report } from './metrics';
import { seeded, shuffle } from './random';
import { holdOut, quantileStrata, stratifiedFolds, type Split } from './split';
import { fitTrees, loss, scoresPerRow, softmax, treeScores, type Objective, type TreeModel, type TreeOptions } from './trees';

export type Model = { objective: Objective; /** The answers, for classification. */ labels: string[] } & (
  | { kind: 'trees'; encoder: BinEncoder; trees: TreeModel; rounds: number }
  | { kind: 'linear'; encoder: LinearEncoder; linear: LinearModel }
);

export interface Importance {
  column: string;
  /** How much worse the guesses get when this column is scrambled: log loss for categories, average error for numbers. */
  harm: number;
  /** Accuracy, or average error, once it is scrambled. */
  scrambled: number;
}

export interface Trained {
  model: Model;
  report: Report;
  /** Columns that matter most first, measured on the held-out rows. */
  importance: Importance[];
  /** Columns that give the answer away on their own: 0 to 1, how much of it. */
  leaks: { column: string; strength: number }[];
  /** Share of held-out rows with an exact twin in the training rows. */
  twins: number;
  trainRows: number;
  /** What was tried, and its loss in cross-validation. */
  tried: { name: string; loss: number }[];
}

export interface TrainOptions {
  seed?: number;
  /** Use these rows rather than picking them (for comparisons with other tools). */
  split?: Split;
  onProgress?: (done: number, stage: string) => void;
}

/** A problem to show as it is. */
export class TrainError extends Error {}

type Candidate = { name: string } & ({ kind: 'trees'; options: TreeOptions } | { kind: 'linear'; l2: number });

const PATIENCE = 25;
/** Straight-line models stop improving with more rows long before trees do. */
const LINEAR_ROWS = 50_000;

function candidates(rows: number, seed: number): Candidate[] {
  const base: TreeOptions = { rounds: 400, learningRate: 0.1, leaves: 31, leafRows: 20, l2: 1, columnShare: 0.8, seed };
  const linear: Candidate[] = [1, 10, 100].map((l2) => ({ kind: 'linear', name: 'line', l2 }));
  if (rows > 10_000) return [{ kind: 'trees', name: 'trees', options: base }, linear[0]!];
  return [
    { kind: 'trees', name: 'trees', options: { ...base, learningRate: 0.05, leafRows: Math.max(5, Math.min(20, Math.round(rows / 100))) } },
    { kind: 'trees', name: 'small trees', options: { ...base, learningRate: 0.05, leaves: 6, leafRows: 5, columnShare: 0.6 } },
    ...linear,
  ];
}

/** 0 or more classes per row, or the number itself. */
function answers(column: FrameColumn, task: Task): { y: Float64Array; labels: string[]; objective: Objective } {
  if (task === 'regression') {
    if (column.kind === 'category') throw new TrainError(`“${column.name}” isn’t a number column, so it can only be predicted as categories.`);
    return { y: column.values, labels: [], objective: { task } };
  }
  if (column.kind !== 'category') throw new Error('Classification needs a category column');
  const used = [...new Set(column.codes)].filter((c) => c >= 0);
  const collator = new Intl.Collator('en', { numeric: true });
  used.sort((a, b) => collator.compare(column.levels[a]!, column.levels[b]!));
  const place = new Map(used.map((code, i) => [code, i]));
  return {
    y: Float64Array.from(column.codes, (c) => place.get(c) ?? NaN),
    labels: used.map((c) => column.levels[c]!),
    objective: { task, classes: used.length },
  };
}

export function train(table: Frame, target: string, task: Task, options: TrainOptions = {}): Trained {
  const seed = options.seed ?? SEED;
  const progress = options.onProgress ?? (() => {});
  progress(0, 'Preparing the columns');

  const { y: allY, labels, objective } = answers(columnNamed(table, target), task);
  const x: Frame = { rows: table.rows, columns: table.columns.filter((c) => c.name !== target) };
  if (x.columns.length === 0) throw new TrainError('Keep at least one column to learn from.');
  const known = Int32Array.from(allY.keys()).filter((row) => !Number.isNaN(allY[row]!));
  if (known.length < LEAST_ROWS) {
    throw new TrainError(`Only ${known.length} rows have a value in “${target}”. It takes at least ${LEAST_ROWS} to learn from and test on.`);
  }
  if (task === 'classification' && labels.length < 2) throw new TrainError(`“${target}” always says “${labels[0]}”, so there is nothing to predict.`);
  if (labels.length > MOST_CLASSES) {
    throw new TrainError(`“${target}” has ${labels.length} different values, too many to predict as categories (the most is ${MOST_CLASSES}).`);
  }
  const strata = task === 'regression' ? spreadBack(quantileStrata(pick(allY, known)), known, table.rows) : allY;
  if (task === 'regression' && known.every((row) => allY[row] === allY[known[0]!])) {
    throw new TrainError(`“${target}” is always ${allY[known[0]!]}, so there is nothing to predict.`);
  }

  const split = options.split ?? holdOut(strata, known, TEST_SHARE, seed);
  const learn = takeRows(x, split.train);
  const learnY = pick(allY, split.train);

  // ── Choose the kind of model, inside the training rows only ──
  const tries = candidates(learn.rows, seed);
  const folds = learn.rows <= 10_000 ? 5 : 7;
  const foldsUsed = learn.rows <= 10_000 ? 5 : 1;
  const fold = stratifiedFolds(pick(strata, split.train), Int32Array.from(learnY.keys()), folds, seed + 1);
  const totals = tries.map(() => ({ loss: 0, rounds: 0 }));
  const steps = foldsUsed * tries.length;
  for (let f = 0; f < foldsUsed; f++) {
    const inner = rowsWhere(fold, (v) => v !== f);
    const outer = rowsWhere(fold, (v) => v === f);
    const [innerX, outerX] = [takeRows(learn, inner), takeRows(learn, outer)];
    const [innerY, outerY] = [pick(learnY, inner), pick(learnY, outer)];
    const bins = BinEncoder.fit(innerX);
    const [innerBins, outerBins] = [bins.encode(innerX), bins.encode(outerX)];
    let linear: ReturnType<typeof prepareLinear> | undefined;
    tries.forEach((candidate, c) => {
      const from = (f * tries.length + c) / steps;
      const report = (part: number) => progress(0.03 + 0.62 * (from + Math.min(1, part) / steps), 'Trying different models');
      report(0);
      const sum = totals[c]!;
      if (candidate.kind === 'trees') {
        const fit = fitTrees(innerBins, bins.features, innerY, objective, candidate.options, { binned: outerBins, y: outerY, patience: PATIENCE }, (r) =>
          report(r / 200),
        );
        sum.loss += fit.bestLoss / foldsUsed;
        sum.rounds += fit.bestRound / foldsUsed;
      } else {
        linear ??= prepareLinear(innerX, innerY, seed);
        const model = fitLinear(linear.design, linear.encoder.features, linear.encoder.width, linear.y, objective, candidate.l2);
        sum.loss += loss(linearScores(model, linear.encoder.features, linear.encoder.encode(outerX)), outerY, objective) / foldsUsed;
      }
    });
  }
  let best = 0;
  totals.forEach((t, i) => (best = t.loss < totals[best]!.loss ? i : best));

  // ── Train the winner on every training row ──
  const winner = tries[best]!;
  let model: Model;
  if (winner.kind === 'trees') {
    const encoder = BinEncoder.fit(learn);
    const rounds = Math.max(1, Math.round(totals[best]!.rounds));
    const { model: trees } = fitTrees(encoder.encode(learn), encoder.features, learnY, objective, { ...winner.options, rounds }, undefined, (r) =>
      progress(0.66 + (0.24 * r) / rounds, 'Training on all the training rows'),
    );
    model = { kind: 'trees', encoder, trees, rounds, objective, labels };
  } else {
    progress(0.7, 'Training on all the training rows');
    const { design, encoder, y } = prepareLinear(learn, learnY, seed);
    model = { kind: 'linear', encoder, linear: fitLinear(design, encoder.features, encoder.width, y, objective, winner.l2), objective, labels };
  }

  // ── Test it, once, on the rows held back ──
  progress(0.9, 'Testing on rows it hasn’t seen');
  const testX = takeRows(x, split.test);
  const testY = pick(allY, split.test);
  const guesses = predict(model, testX);
  const report =
    guesses.task === 'classification'
      ? classificationReport(testY, guesses.codes, labels, mostCommon(learnY, labels.length))
      : regressionReport(testY, guesses.values, learnY);

  progress(0.92, 'Finding the columns that matter');
  const importance = measureImportance(model, testX, testY, seed, (part) => progress(0.92 + 0.07 * part, 'Finding the columns that matter'));
  const leaks = findLeaks(learn, learnY, task, labels.length, fold);
  const twins = shareOfTwins(learn, learnY, testX, testY);
  progress(1, 'Done');
  return {
    model,
    report,
    importance,
    leaks,
    twins,
    trainRows: learn.rows,
    tried: tries.map((t, i) => ({ name: t.name, loss: totals[i]!.loss })),
  };
}

const pick = (values: ArrayLike<number>, rows: Int32Array): Float64Array => Float64Array.from(rows, (row) => values[row]!);

const rowsWhere = (fold: Uint8Array, wanted: (v: number) => boolean) => Int32Array.from(fold.keys()).filter((i) => wanted(fold[i]!));

function spreadBack(values: Int32Array, rows: Int32Array, size: number): Int32Array {
  const out = new Int32Array(size);
  rows.forEach((row, i) => (out[row] = values[i]!));
  return out;
}

function mostCommon(y: Float64Array, classes: number): number {
  const counts = new Float64Array(classes);
  for (const v of y) counts[v]!++;
  return counts.indexOf(Math.max(...counts));
}

function prepareLinear(frame: Frame, y: Float64Array, seed: number) {
  if (frame.rows > LINEAR_ROWS) {
    const some = shuffle(Int32Array.from(y.keys()), seeded(seed + 2)).slice(0, LINEAR_ROWS);
    [frame, y] = [takeRows(frame, some), pick(y, some)];
  }
  const encoder = LinearEncoder.fit(frame);
  return { encoder, design: encoder.encode(frame), y };
}

// ── Predicting ───────────────────────────────────────────────────────────────

export type Predictions =
  | { task: 'regression'; values: Float64Array }
  /** `codes` are positions in the model's labels; `chances` how sure it is of each. */
  | { task: 'classification'; codes: Int32Array; chances: Float64Array };

function rawScores(model: Model, encoded: Encoded): Float64Array {
  return model.kind === 'trees'
    ? treeScores(model.trees, model.encoder.features, encoded as ReturnType<BinEncoder['encode']>)
    : linearScores(model.linear, model.encoder.features, encoded as ReturnType<LinearEncoder['encode']>);
}

type Encoded = ReturnType<BinEncoder['encode']> | ReturnType<LinearEncoder['encode']>;

/** `frame` needs the columns the model was trained on, in the same order. */
export function predict(model: Model, frame: Frame): Predictions {
  return fromScores(model, rawScores(model, model.encoder.encode(frame)));
}

function fromScores(model: Model, scores: Float64Array): Predictions {
  if (model.objective.task === 'regression') return { task: 'regression', values: scores };
  const k = scoresPerRow(model.objective);
  const rows = scores.length / k;
  const codes = new Int32Array(rows);
  const chances = new Float64Array(rows);
  const row = new Float64Array(k);
  for (let i = 0; i < rows; i++) {
    if (k === 1) {
      const p = 1 / (1 + Math.exp(-scores[i]!));
      codes[i] = p > 0.5 ? 1 : 0;
      chances[i] = Math.max(p, 1 - p);
      continue;
    }
    for (let c = 0; c < k; c++) row[c] = scores[i * k + c]!;
    softmax(row);
    let top = 0;
    for (let c = 1; c < k; c++) if (row[c]! > row[top]!) top = c;
    codes[i] = top;
    chances[i] = row[top]!;
  }
  return { task: 'classification', codes, chances };
}

// ── What matters, and what looks too good ────────────────────────────────────

const IMPORTANCE_ROWS = 4000;

/** Scrambles one column at a time in the held-out rows and sees how much worse the guesses get. */
function measureImportance(model: Model, frame: Frame, y: Float64Array, seed: number, progress: (part: number) => void): Importance[] {
  const random = seeded(seed + 3);
  if (frame.rows > IMPORTANCE_ROWS) {
    const some = shuffle(Int32Array.from(y.keys()), random).slice(0, IMPORTANCE_ROWS);
    [frame, y] = [takeRows(frame, some), pick(y, some)];
  }
  const repeats = frame.rows < 1000 ? 10 : 3;
  const encoded = model.encoder.encode(frame);
  const columns = 'bins' in encoded ? encoded.bins : encoded.columns;
  // Average error for numbers, as shown next to it; log loss for categories, which notices more than accuracy does.
  const badness = (scores: Float64Array) => (model.objective.task === 'regression' ? plainScore(fromScores(model, scores), y) : loss(scores, y, model.objective));
  const usual = badness(rawScores(model, encoded));
  const swap = (cols: (typeof columns)[number][]) => ('bins' in encoded ? { ...encoded, bins: cols } : { ...encoded, columns: cols }) as Encoded;
  const out = frame.columns.map((column, index) => {
    let [harm, scrambled] = [0, 0];
    for (let r = 0; r < repeats; r++) {
      const order = shuffle(Int32Array.from(y.keys()), random);
      const mixed = columns.map((values, f) =>
        model.encoder.features[f]!.column === index ? (values as Uint8Array).map((_, i) => values[order[i]!]!) : values,
      );
      const scores = rawScores(model, swap(mixed));
      harm += (badness(scores) - usual) / repeats;
      scrambled += plainScore(fromScores(model, scores), y) / repeats;
    }
    progress((index + 1) / frame.columns.length);
    return { column: column.name, harm: Math.max(0, harm), scrambled };
  });
  return out.sort((a, b) => b.harm - a.harm);
}

/** Accuracy, or average error. */
function plainScore(guesses: Predictions, y: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < y.length; i++) {
    sum += guesses.task === 'classification' ? (guesses.codes[i] === y[i] ? 1 : 0) : Math.abs(guesses.values[i]! - y[i]!);
  }
  return sum / y.length;
}

/**
 * How much of the answer one column must give away on its own to look
 * suspicious. Honest number columns often follow each other closely (a stone's
 * weight and its price), so numbers need stronger evidence than categories.
 */
const LEAK: Record<Task, number> = { classification: 0.9, regression: 0.97 };

/**
 * Columns that on their own all but give the answer: often something filled in
 * after the fact, such as a refund date when predicting refunds. Each column is
 * cut into bins on most of the training rows and checked on the others.
 */
function findLeaks(frame: Frame, y: Float64Array, task: Task, classes: number, fold: Uint8Array): Trained['leaks'] {
  const fit = rowsWhere(fold, (v) => v !== 0);
  const check = rowsWhere(fold, (v) => v === 0);
  const [fitY, checkY] = [pick(y, fit), pick(y, check)];
  const average = fitY.reduce((a, b) => a + b, 0) / fitY.length;
  const usual = task === 'classification' ? mostCommon(fitY, classes) : average;
  // A share of the errors the simple guess makes; with very few of those it says nothing.
  let usualErrors = 0;
  for (const v of checkY) usualErrors += task === 'classification' ? (v === usual ? 0 : 1) : (v - usual) ** 2;
  if (task === 'classification' ? usualErrors < 5 : usualErrors === 0) return [];
  const out: Trained['leaks'] = [];
  for (const column of frame.columns) {
    const part: Frame = { rows: fit.length, columns: [take(column, fit)] };
    const encoder = BinEncoder.fit(part);
    const feature = encoder.features[0]!;
    const bins = BinEncoder.size(feature);
    const guess = new Float64Array(bins).fill(usual);
    const fitBins = encoder.encode(part).bins[0]!;
    if (task === 'classification') {
      const counts = new Float64Array(bins * classes);
      fitBins.forEach((b, i) => counts[b * classes + fitY[i]!]!++);
      for (let b = 0; b < bins; b++) {
        const row = counts.subarray(b * classes, (b + 1) * classes);
        const most = Math.max(...row);
        if (most > 0) guess[b] = row.indexOf(most);
      }
    } else {
      const [sum, count] = [new Float64Array(bins), new Float64Array(bins)];
      fitBins.forEach((b, i) => {
        sum[b]! += fitY[i]!;
        count[b]!++;
      });
      for (let b = 0; b < bins; b++) if (count[b]! > 0) guess[b] = sum[b]! / count[b]!;
    }
    let errors = 0;
    encoder.encode({ rows: check.length, columns: [take(column, check)] }).bins[0]!.forEach((b, i) => {
      errors += task === 'classification' ? (guess[b] === checkY[i] ? 0 : 1) : (guess[b]! - checkY[i]!) ** 2;
    });
    const strength = 1 - errors / usualErrors;
    if (strength >= LEAK[task]) out.push({ column: column.name, strength });
  }
  return out.sort((a, b) => b.strength - a.strength);
}

/** The share of test rows that also appear, value for value, in the training rows. */
function shareOfTwins(learn: Frame, learnY: Float64Array, test: Frame, testY: Float64Array): number {
  const seen = new Set(rowHashes(learn, learnY));
  let twins = 0;
  for (const hash of rowHashes(test, testY)) if (seen.has(hash)) twins++;
  return twins / Math.max(1, test.rows);
}

/** 53-bit fingerprints, so an accidental match is out of the question at this size. */
function rowHashes(frame: Frame, y: Float64Array): Float64Array {
  const [low, high] = [new Uint32Array(frame.rows).fill(0x811c9dc5), new Uint32Array(frame.rows).fill(0x9e3779b9)];
  const bits = new Float64Array(1);
  const words = new Uint32Array(bits.buffer);
  const mix = (i: number, value: number) => {
    bits[0] = value;
    for (const word of words) {
      low[i] = Math.imul(low[i]! ^ word, 0x01000193) ^ (low[i]! >>> 15);
      high[i] = Math.imul(high[i]! ^ word, 0x85ebca6b) ^ (high[i]! >>> 13);
    }
  };
  for (const column of frame.columns) {
    if (column.kind === 'category') column.codes.forEach((code, i) => mix(i, code));
    else column.values.forEach((value, i) => mix(i, Number.isNaN(value) ? -1.5e300 : value));
  }
  y.forEach((value, i) => mix(i, value));
  return Float64Array.from(low, (value, i) => (high[i]! & 0x1fffff) * 4294967296 + value);
}
