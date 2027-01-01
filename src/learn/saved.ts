/**
 * A trained model as a file, and back. The file is JSON text anyone can read.
 * It holds what guessing needs and a summary of the score, never a row.
 *
 * It may come from someone else, so `unpack` takes nothing on trust: every
 * part is checked and copied into fresh objects, and a tree can only lead
 * forwards, so a damaged file is refused rather than followed in circles.
 */
import { BinEncoder, LinearEncoder, type BinnedFeature, type LinearFeature } from './encode';
import { MOST_CLASSES } from './limits';
import type { Report, Score } from './metrics';
import { KIND, type Reading } from './sql';
import type { Model } from './train';
import { scoresPerRow, type Objective, type Tree } from './trees';

const FORMAT = 'blobsmash-model';
const VERSION = 1;

export interface Input {
  name: string;
  reading: Reading;
}

interface About {
  target: string;
  /** The columns it learned from, in the model's order. */
  inputs: Input[];
  trainRows: number;
  /** YYYY-MM-DD, and the name of the file it learned from. */
  trainedOn: string;
  file: string;
}

export interface SavedModel extends About {
  model: Model;
  report: Report;
}

export interface OpenedModel extends About {
  model: Model;
  score: Score;
  holds: Held[];
}

/** Values copied from the data, by column. */
export interface Held {
  column: string;
  values: string[];
}

/** A problem with the file, to show as it is. */
export class ModelFileError extends Error {}

// ── Writing ──────────────────────────────────────────────────────────────────

export function pack({ model, report, target, inputs, trainRows, trainedOn, file }: SavedModel): string {
  const shared = { objective: model.objective, labels: model.labels };
  // `known` maps each category to its place in this list.
  const features = model.encoder.features.map((f) => (f.categorical ? { ...f, known: [...f.known.keys()] } : 'cuts' in f ? { ...f, cuts: [...f.cuts] } : f));
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    target,
    inputs,
    trainRows,
    trainedOn,
    file,
    score: summary(report),
    model:
      model.kind === 'trees'
        ? { kind: 'trees', ...shared, rounds: model.rounds, encoder: { features }, trees: { start: [...model.trees.start], scores: model.trees.scores, trees: model.trees.trees.map(packTree) } }
        : { kind: 'linear', ...shared, encoder: { features, width: model.encoder.width }, linear: { ...model.linear, weights: [...model.linear.weights] } },
  });
}

/** The report without anything taken from a row: real answers and mix-ups stay behind. */
function summary(report: Report): Score {
  if (report.task === 'classification') {
    const { task, testRows, accuracy, accuracyRange, f1, baseline } = report;
    return { task, testRows, accuracy, accuracyRange, f1, baseline };
  }
  const { task, testRows, r2, mae, maeRange, baseline } = report;
  return { task, testRows, r2, mae, maeRange, baseline };
}

const packTree = (tree: Tree) => ({
  feature: [...tree.feature],
  cut: [...tree.cut],
  // A category split is written as the places that go left.
  groups: Array.from(tree.feature, (_, node) => {
    const group = tree.groups[node];
    return group ? Array.from(group.keys()).filter((bin) => group[bin]) : null;
  }),
  blankLeft: [...tree.blankLeft],
  left: [...tree.left],
  right: [...tree.right],
  value: [...tree.value],
});

/** What a saved model would hold from the data, to show before saving. */
export function heldBy(model: Model, target: string, inputs: Input[]): Held[] {
  const held = model.labels.length ? [{ column: target, values: [...model.labels] }] : [];
  for (const f of model.encoder.features) {
    const input = inputs[f.column]!;
    if (f.categorical && input.reading === 'category' && f.known.size) held.push({ column: input.name, values: [...f.known.keys()] });
  }
  return held;
}

// ── Reading ──────────────────────────────────────────────────────────────────

const DAMAGED = 'This isn’t a model file, or it is damaged.';

function check(ok: unknown): asserts ok {
  if (!ok) throw new ModelFileError(DAMAGED);
}

type Fields = Record<string, unknown>;
function fields(v: unknown): Fields {
  check(typeof v === 'object' && v !== null && !Array.isArray(v));
  return v as Fields;
}
function list(v: unknown, length?: number): unknown[] {
  check(Array.isArray(v) && (length === undefined || v.length === length));
  return v;
}
function text(v: unknown): string {
  check(typeof v === 'string');
  return v;
}
function number(v: unknown): number {
  check(typeof v === 'number' && Number.isFinite(v));
  return v;
}
function whole(v: unknown, least: number, most: number): number {
  const n = number(v);
  check(Number.isInteger(n) && n >= least && n <= most);
  return n;
}
const numbers = (v: unknown, length?: number) => list(v, length).map(number);
const wholes = (v: unknown, length: number, least: number, most: number) => list(v, length).map((n) => whole(n, least, most));
function texts(v: unknown): string[] {
  const all = list(v).map(text);
  check(new Set(all).size === all.length);
  return all;
}
function oneOf<T extends string>(v: unknown, options: readonly T[]): T {
  check(options.includes(v as T));
  return v as T;
}

const READINGS = Object.keys(KIND) as Reading[];
const PARTS = ['value', 'month', 'weekday', 'day', 'hour'] as const;
const MANY = 1e9;

export function unpack(source: string): OpenedModel {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new ModelFileError(DAMAGED);
  }
  const top = fields(parsed);
  check(top.format === FORMAT);
  if (whole(top.version, 1, MANY) > VERSION) {
    throw new ModelFileError('This model was saved by a newer version of blobsmash. Reload this page while you’re online, then open it again.');
  }
  const inputs = list(top.inputs).map((v): Input => ({ name: text(fields(v).name), reading: oneOf(fields(v).reading, READINGS) }));
  check(inputs.length > 0);
  const target = text(top.target);
  const model = readModel(fields(top.model), inputs);
  const trainedOn = text(top.trainedOn);
  check(/^\d{4}-\d{2}-\d{2}$/.test(trainedOn));
  return {
    model, target, inputs, trainedOn,
    file: text(top.file),
    trainRows: whole(top.trainRows, 1, MANY),
    score: readScore(fields(top.score), model.objective),
    holds: heldBy(model, target, inputs),
  };
}

function readScore(v: Fields, objective: Objective): Score {
  check(v.task === objective.task);
  const base = fields(v.baseline);
  const range = (r: unknown) => numbers(r, 2) as [number, number];
  const testRows = whole(v.testRows, 1, MANY);
  return objective.task === 'classification'
    ? { task: 'classification', testRows, accuracy: number(v.accuracy), accuracyRange: range(v.accuracyRange), f1: number(v.f1), baseline: { label: text(base.label), accuracy: number(base.accuracy), f1: number(base.f1) } }
    : { task: 'regression', testRows, r2: number(v.r2), mae: number(v.mae), maeRange: range(v.maeRange), baseline: { value: number(base.value), mae: number(base.mae), r2: number(base.r2) } };
}

function readModel(v: Fields, inputs: Input[]): Model {
  const kind = oneOf(v.kind, ['trees', 'linear'] as const);
  const goal = fields(v.objective);
  const labels = texts(v.labels);
  const task = oneOf(goal.task, ['classification', 'regression'] as const);
  const objective: Objective = task === 'regression' ? { task } : { task, classes: whole(goal.classes, 2, MOST_CLASSES) };
  check(labels.length === (objective.task === 'classification' ? objective.classes : 0));
  const scores = scoresPerRow(objective);
  const encoder = fields(v.encoder);

  if (kind === 'trees') {
    const features = list(encoder.features).map((f) => readBinned(fields(f), inputs));
    const trees = fields(v.trees);
    check(trees.scores === scores);
    const grown = list(trees.trees).map((t) => readTree(fields(t), features));
    check(grown.length % scores === 0);
    return {
      kind, objective, labels,
      rounds: whole(v.rounds, 0, MANY),
      encoder: BinEncoder.of(inputs.map(({ name, reading }) => ({ name, kind: KIND[reading] })), features),
      trees: { start: Float64Array.from(numbers(trees.start, scores)), trees: grown, scores },
    };
  }
  const width = whole(encoder.width, 0, 1e6);
  const features = list(encoder.features).map((f) => readLinear(fields(f), inputs, width));
  const linear = fields(v.linear);
  check(linear.scores === scores && linear.width === width);
  return {
    kind, objective, labels,
    encoder: LinearEncoder.of(features, width),
    linear: { weights: Float64Array.from(numbers(linear.weights, (width + 1) * scores)), width, scores, center: number(linear.center), spread: number(linear.spread) },
  };
}

const placed = (known: string[]) => new Map(known.map((level, i) => [level, i]));

function readBinned(v: Fields, inputs: Input[]): BinnedFeature {
  const column = whole(v.column, 0, inputs.length - 1);
  // The encoder reads a column by its kind, so the two must agree.
  check(v.categorical === (KIND[inputs[column]!.reading] === 'category'));
  if (v.categorical) {
    const known = texts(v.known);
    check(known.length <= 254);
    return { column, categorical: true, known: placed(known) };
  }
  const cuts = numbers(v.cuts);
  check(cuts.length <= 254 && cuts.every((cut, i) => i === 0 || cut > cuts[i - 1]!));
  return { column, categorical: false, part: oneOf(v.part, PARTS), cuts: Float64Array.from(cuts) };
}

function readLinear(v: Fields, inputs: Input[], width: number): LinearFeature {
  const column = whole(v.column, 0, inputs.length - 1);
  const isCategory = KIND[inputs[column]!.reading] === 'category';
  const offset = whole(v.offset, 0, width);
  const size = whole(v.size, 0, width - offset);
  if (v.categorical === true) {
    const known = texts(v.known);
    // On a number or a date this is the "was it blank" switch.
    check(known.length === size && (isCategory || size === 1));
    return { column, offset, size, categorical: true, known: placed(known) };
  }
  check(v.categorical === false && !isCategory && size === 1);
  return { column, offset, size, categorical: false, part: oneOf(v.part, PARTS), middle: number(v.middle), mean: number(v.mean), spread: number(v.spread) };
}

function readTree(v: Fields, features: BinnedFeature[]): Tree {
  const nodes = list(v.feature).length;
  check(nodes >= 1 && nodes <= 32_767);
  const feature = wholes(v.feature, nodes, -1, features.length - 1);
  const left = wholes(v.left, nodes, 0, nodes - 1);
  const right = wholes(v.right, nodes, 0, nodes - 1);
  const groups = list(v.groups, nodes).map((group, node) => {
    const split = feature[node]!;
    if (split >= 0) {
      // Branches always lead to a later node, so no row can go round in circles.
      check(left[node]! > node && right[node]! > node);
      check(features[split]!.categorical === (group !== null));
    }
    if (group === null) return undefined;
    const goesLeft = new Uint8Array(256);
    for (const bin of list(group)) goesLeft[whole(bin, 0, 255)] = 1;
    return goesLeft;
  });
  return {
    feature: Int16Array.from(feature),
    cut: Uint8Array.from(wholes(v.cut, nodes, 0, 255)),
    groups,
    blankLeft: Uint8Array.from(wholes(v.blankLeft, nodes, 0, 1)),
    left: Int16Array.from(left),
    right: Int16Array.from(right),
    value: Float64Array.from(numbers(v.value, nodes)),
  };
}
