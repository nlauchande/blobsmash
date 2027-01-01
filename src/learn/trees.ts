/**
 * Gradient-boosted decision trees: many small trees, each one correcting what
 * the ones before got wrong. The same idea as scikit-learn's
 * HistGradientBoosting and LightGBM: values are put in up to 255 bins, trees
 * grow their most useful leaf first, blanks learn which way to go, and
 * categories are split as groups rather than given a made-up order.
 */
import { BinEncoder, type Binned, type BinnedFeature } from './encode';
import { seeded, shuffle } from './random';

/** What is being learned: a number, a yes/no answer (1 score), or one of several answers (1 score each). */
export type Objective = { task: 'regression' } | { task: 'classification'; classes: number };

export const scoresPerRow = (o: Objective) => (o.task === 'regression' || o.classes === 2 ? 1 : o.classes);

export interface TreeOptions {
  rounds: number;
  learningRate: number;
  leaves: number;
  /** Fewest training rows in a leaf. */
  leafRows: number;
  /** Shrinks leaf values, more so for leaves with little evidence. */
  l2: number;
  /** Share of columns each tree may use. */
  columnShare: number;
  seed: number;
}

export interface Tree {
  /** Feature index per node, or -1 for a leaf. */
  feature: Int16Array;
  /** Numbers go left when their bin is at most this. */
  cut: Uint8Array;
  /** Per node, for category splits: 256 flags, 1 meaning go left. */
  groups: (Uint8Array | undefined)[];
  blankLeft: Uint8Array;
  left: Int16Array;
  right: Int16Array;
  value: Float64Array;
}

export interface TreeModel {
  start: Float64Array;
  /** rounds × scores per row. */
  trees: Tree[];
  scores: number;
}

interface Best {
  gain: number;
  feature: number;
  cut: number;
  group?: Uint8Array;
  blankLeft: boolean;
}

interface Leaf {
  node: number;
  from: number;
  to: number;
  g: number;
  h: number;
  hist: Float64Array;
  best?: Best;
}

/** Extra shrinkage for category splits, which can fit noise more easily. */
const CATEGORY_L2 = 10;
const CATEGORY_SMOOTH = 10;

class Grower {
  private readonly offsets: Int32Array;
  private readonly sizes: Int32Array;
  private readonly total: number;
  private readonly pool: Float64Array[] = [];
  private readonly order: Int32Array;
  private readonly spare: Int32Array;
  private readonly og: Float64Array;
  private readonly oh: Float64Array;

  constructor(
    private readonly bins: Uint8Array[],
    private readonly features: BinnedFeature[],
    private readonly rows: number,
    private readonly o: TreeOptions,
  ) {
    this.sizes = Int32Array.from(features, (f) => BinEncoder.size(f));
    this.offsets = new Int32Array(features.length);
    let at = 0;
    this.sizes.forEach((size, i) => {
      this.offsets[i] = at;
      at += size * 3;
    });
    this.total = at;
    this.order = new Int32Array(rows);
    this.spare = new Int32Array(rows);
    this.og = new Float64Array(rows);
    this.oh = new Float64Array(rows);
  }

  /** Adds up gradient, weight and row count per bin of every feature in use. */
  private histogram(from: number, to: number, g: Float64Array, h: Float64Array, used: number[]): Float64Array {
    const hist = this.pool.pop()?.fill(0) ?? new Float64Array(this.total);
    const { order, og, oh } = this;
    for (let i = from; i < to; i++) {
      og[i] = g[order[i]!]!;
      oh[i] = h[order[i]!]!;
    }
    for (const f of used) addUp(hist, this.offsets[f]!, this.bins[f]!, order, og, oh, from, to);
    return hist;
  }

  private findBest(leaf: Leaf, used: number[]): Best | undefined {
    const count = leaf.to - leaf.from;
    const { leafRows, l2 } = this.o;
    if (count < 2 * leafRows) return undefined;
    const parent = (leaf.g * leaf.g) / (leaf.h + l2);
    let best: Best | undefined;
    let bestGain = 1e-7;
    const { hist } = leaf;
    for (const f of used) {
      const off = this.offsets[f]!;
      const blank = this.sizes[f]! - 1;
      const bg = hist[off + blank * 3]!;
      const bh = hist[off + blank * 3 + 1]!;
      const bc = hist[off + blank * 3 + 2]!;
      if (this.features[f]!.categorical) {
        const found = this.bestGroup(leaf, off, blank, count, bestGain);
        if (found) {
          bestGain = found.gain;
          best = { ...found, feature: f, cut: 0 };
        }
        continue;
      }
      for (let side = 0; side < (bc > 0 ? 2 : 1); side++) {
        // side 0: blanks go right; side 1: blanks go left.
        let lg = side ? bg : 0;
        let lh = side ? bh : 0;
        let lc = side ? bc : 0;
        for (let b = 0; b < blank; b++) {
          const at = off + b * 3;
          const n = hist[at + 2]!;
          if (n === 0) continue;
          lg += hist[at]!;
          lh += hist[at + 1]!;
          lc += n;
          if (lc < leafRows) continue;
          if (count - lc < leafRows) break;
          const rg = leaf.g - lg;
          const gain = (lg * lg) / (lh + l2) + (rg * rg) / (leaf.h - lh + l2) - parent;
          if (gain > bestGain) {
            bestGain = gain;
            best = { gain, feature: f, cut: b, blankLeft: bc > 0 ? side === 1 : lc * 2 > count };
          }
        }
      }
    }
    return best;
  }

  /** Orders categories by how far they pull the answer, then looks for the best place to cut that order. */
  private bestGroup(leaf: Leaf, off: number, blank: number, count: number, floor: number): Omit<Best, 'feature' | 'cut'> | undefined {
    const { hist } = leaf;
    const { leafRows } = this.o;
    const l2 = this.o.l2 + CATEGORY_L2;
    const present: number[] = [];
    for (let b = 0; b <= blank; b++) if (hist[off + b * 3 + 2]! > 0) present.push(b);
    if (present.length < 2) return undefined;
    const pull = (b: number) => hist[off + b * 3]! / (hist[off + b * 3 + 1]! + CATEGORY_SMOOTH);
    present.sort((a, b) => pull(a) - pull(b) || a - b);
    const parent = (leaf.g * leaf.g) / (leaf.h + l2);
    let [lg, lh, lc] = [0, 0, 0];
    let bestGain = floor;
    let bestAt = -1;
    let leftRows = 0;
    for (let i = 0; i < present.length - 1; i++) {
      const at = off + present[i]! * 3;
      lg += hist[at]!;
      lh += hist[at + 1]!;
      lc += hist[at + 2]!;
      if (lc < leafRows) continue;
      if (count - lc < leafRows) break;
      const rg = leaf.g - lg;
      const gain = (lg * lg) / (lh + l2) + (rg * rg) / (leaf.h - lh + l2) - parent;
      if (gain > bestGain) {
        bestGain = gain;
        bestAt = i;
        leftRows = lc;
      }
    }
    if (bestAt < 0) return undefined;
    // Categories this leaf has never seen follow the bigger side.
    const group = new Uint8Array(blank + 1).fill(leftRows * 2 > count ? 1 : 0);
    present.forEach((b, i) => (group[b] = i <= bestAt ? 1 : 0));
    return { gain: bestGain, group, blankLeft: group[blank] === 1 };
  }

  /** Grows one tree and adds its (shrunken) values to `scores[row * stride + at]`. */
  grow(g: Float64Array, h: Float64Array, used: number[], scores: Float64Array, stride: number, at: number): Tree {
    const max = this.o.leaves * 2 - 1;
    const tree: Tree = {
      feature: new Int16Array(max).fill(-1),
      cut: new Uint8Array(max),
      groups: new Array<Uint8Array | undefined>(max),
      blankLeft: new Uint8Array(max),
      left: new Int16Array(max),
      right: new Int16Array(max),
      value: new Float64Array(max),
    };
    const { order } = this;
    let [sumG, sumH] = [0, 0];
    for (let i = 0; i < this.rows; i++) {
      order[i] = i;
      sumG += g[i]!;
      sumH += h[i]!;
    }
    const root: Leaf = { node: 0, from: 0, to: this.rows, g: sumG, h: sumH, hist: this.histogram(0, this.rows, g, h, used) };
    root.best = this.findBest(root, used);
    const leaves: Leaf[] = [root];
    let nodes = 1;
    while (leaves.length < this.o.leaves) {
      let pick = -1;
      for (let i = 0; i < leaves.length; i++) {
        if (leaves[i]!.best && (pick < 0 || leaves[i]!.best!.gain > leaves[pick]!.best!.gain)) pick = i;
      }
      if (pick < 0) break;
      const leaf = leaves[pick]!;
      const best = leaf.best!;
      const mid = this.partition(leaf, best);
      const leftSmaller = mid - leaf.from <= leaf.to - mid;
      const small = leftSmaller ? this.histogram(leaf.from, mid, g, h, used) : this.histogram(mid, leaf.to, g, h, used);
      const rest = leaf.hist;
      for (const f of used) {
        const end = this.offsets[f]! + this.sizes[f]! * 3;
        for (let i = this.offsets[f]!; i < end; i++) rest[i]! -= small[i]!;
      }
      const [lh, rh] = leftSmaller ? [small, rest] : [rest, small];
      const node = leaf.node;
      tree.feature[node] = best.feature;
      tree.cut[node] = best.cut;
      tree.groups[node] = best.group;
      tree.blankLeft[node] = best.blankLeft ? 1 : 0;
      tree.left[node] = nodes;
      tree.right[node] = nodes + 1;
      const [lg, lw] = this.sums(leaf.from, mid, g, h);
      const left: Leaf = { node: nodes, from: leaf.from, to: mid, g: lg, h: lw, hist: lh };
      const right: Leaf = { node: nodes + 1, from: mid, to: leaf.to, g: leaf.g - lg, h: leaf.h - lw, hist: rh };
      nodes += 2;
      left.best = this.findBest(left, used);
      right.best = this.findBest(right, used);
      leaves[pick] = left;
      leaves.push(right);
    }
    for (const leaf of leaves) {
      const value = (-this.o.learningRate * leaf.g) / (leaf.h + this.o.l2);
      tree.value[leaf.node] = value;
      for (let i = leaf.from; i < leaf.to; i++) scores[order[i]! * stride + at]! += value;
      this.pool.push(leaf.hist);
    }
    return tree;
  }

  private sums(from: number, to: number, g: Float64Array, h: Float64Array): [number, number] {
    let [sg, sh] = [0, 0];
    for (let i = from; i < to; i++) {
      sg += g[this.order[i]!]!;
      sh += h[this.order[i]!]!;
    }
    return [sg, sh];
  }

  /** Puts the leaf's rows that go left first, and returns where the right side starts. */
  private partition(leaf: Leaf, best: Best): number {
    const { order, spare } = this;
    const col = this.bins[best.feature]!;
    const blank = this.sizes[best.feature]! - 1;
    let left = leaf.from;
    let kept = 0;
    for (let i = leaf.from; i < leaf.to; i++) {
      const row = order[i]!;
      const b = col[row]!;
      if (best.group ? best.group[b] === 1 : b === blank ? best.blankLeft : b <= best.cut) order[left++] = row;
      else spare[kept++] = row;
    }
    order.set(spare.subarray(0, kept), left);
    return left;
  }
}

function addUp(hist: Float64Array, off: number, col: Uint8Array, order: Int32Array, og: Float64Array, oh: Float64Array, from: number, to: number) {
  for (let i = from; i < to; i++) {
    const at = off + col[order[i]!]! * 3;
    hist[at]! += og[i]!;
    hist[at + 1]! += oh[i]!;
    hist[at + 2]! += 1;
  }
}

/** Adds one tree's values to `scores[row * stride + at]`. */
function addTree(tree: Tree, bins: Uint8Array[], features: BinnedFeature[], rows: number, scores: Float64Array, stride: number, at: number) {
  const { feature, cut, groups, blankLeft, left, right, value } = tree;
  if (feature[0]! < 0) {
    for (let r = 0; r < rows; r++) scores[r * stride + at]! += value[0]!;
    return;
  }
  const blanks = Int32Array.from(features, (f) => BinEncoder.size(f) - 1);
  for (let r = 0; r < rows; r++) {
    let node = 0;
    for (let f = feature[0]!; f >= 0; f = feature[node]!) {
      const b = bins[f]![r]!;
      const group = groups[node];
      const goLeft = group ? group[b] === 1 : b === blanks[f] ? blankLeft[node] === 1 : b <= cut[node]!;
      node = goLeft ? left[node]! : right[node]!;
    }
    scores[r * stride + at]! += value[node]!;
  }
}

/** Turns one row's raw scores into chances that add up to 1, in place. */
export function softmax(row: Float64Array) {
  let max = -Infinity;
  for (const v of row) max = Math.max(max, v);
  let sum = 0;
  for (let k = 0; k < row.length; k++) sum += row[k] = Math.exp(row[k]! - max);
  for (let k = 0; k < row.length; k++) row[k]! /= sum;
}

/** Average loss of raw scores: squared error for numbers, log loss for categories. */
export function loss(scores: Float64Array, y: Float64Array, objective: Objective): number {
  const n = y.length;
  let total = 0;
  if (objective.task === 'regression') {
    for (let i = 0; i < n; i++) total += (scores[i]! - y[i]!) ** 2;
  } else if (objective.classes === 2) {
    for (let i = 0; i < n; i++) {
      const s = scores[i]!;
      total += Math.max(s, 0) - s * y[i]! + Math.log1p(Math.exp(-Math.abs(s)));
    }
  } else {
    const k = objective.classes;
    for (let i = 0; i < n; i++) {
      let max = -Infinity;
      for (let c = 0; c < k; c++) max = Math.max(max, scores[i * k + c]!);
      let sum = 0;
      for (let c = 0; c < k; c++) sum += Math.exp(scores[i * k + c]! - max);
      total += Math.log(sum) + max - scores[i * k + y[i]!]!;
    }
  }
  return total / Math.max(1, n);
}

/** Every row's starting score: the average answer. */
export function startScores(y: Float64Array, objective: Objective): Float64Array {
  if (objective.task === 'regression') return Float64Array.of(y.reduce((a, b) => a + b, 0) / y.length);
  const counts = new Float64Array(objective.classes);
  for (const v of y) counts[v]!++;
  // Half a row each, so an answer missing from this fold isn't declared impossible.
  const share = Array.from(counts, (c) => (c + 0.5) / (y.length + 0.5 * objective.classes));
  return objective.classes === 2 ? Float64Array.of(Math.log(share[1]! / share[0]!)) : Float64Array.from(share, Math.log);
}

export interface Watch {
  binned: Binned;
  y: Float64Array;
  /** Stop after this many rounds without improvement. */
  patience: number;
}

export interface Fitted {
  model: TreeModel;
  /** The round that did best on the watched rows, and its loss there. */
  bestRound: number;
  bestLoss: number;
}

/**
 * Trains on `binned` and `y` (a number, or a class index). With `watch`, stops
 * once those rows stop improving. `onRound` is called after each round.
 */
export function fitTrees(
  binned: Binned,
  features: BinnedFeature[],
  y: Float64Array,
  objective: Objective,
  options: TreeOptions,
  watch?: Watch,
  onRound: (round: number) => void = () => {},
): Fitted {
  const n = binned.rows;
  const k = scoresPerRow(objective);
  const start = startScores(y, objective);
  const spread = (rows: number) => {
    const s = new Float64Array(rows * k);
    for (let i = 0; i < s.length; i++) s[i] = start[i % k]!;
    return s;
  };
  const scores = spread(n);
  const watched = watch ? spread(watch.binned.rows) : undefined;
  const grower = new Grower(binned.bins, features, n, options);
  const random = seeded(options.seed);
  const all = features.map((_, i) => i).filter((i) => BinEncoder.size(features[i]!) > 1);
  const perTree = Math.max(1, Math.min(all.length, Math.ceil(all.length * options.columnShare)));
  const g = new Float64Array(n);
  const h = new Float64Array(n);
  const chances = k > 1 ? new Float64Array(n * k) : undefined;
  const row = new Float64Array(k);
  const trees: Tree[] = [];
  let bestLoss = watched ? loss(watched, watch!.y, objective) : 0;
  let bestRound = 0;
  for (let round = 1; round <= options.rounds; round++) {
    if (chances) {
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < k; c++) row[c] = scores[i * k + c]!;
        softmax(row);
        chances.set(row, i * k);
      }
    }
    for (let c = 0; c < k; c++) {
      if (objective.task === 'regression') {
        for (let i = 0; i < n; i++) {
          g[i] = scores[i]! - y[i]!;
          h[i] = 1;
        }
      } else {
        for (let i = 0; i < n; i++) {
          const p = chances ? chances[i * k + c]! : 1 / (1 + Math.exp(-scores[i]!));
          g[i] = p - (chances ? (y[i] === c ? 1 : 0) : y[i]!);
          h[i] = Math.max(p * (1 - p), 1e-12);
        }
      }
      const used = perTree < all.length ? shuffle(all.slice(), random).slice(0, perTree).sort((a, b) => a - b) : all;
      const tree = grower.grow(g, h, used, scores, k, c);
      trees.push(tree);
      if (watched) addTree(tree, watch!.binned.bins, features, watch!.binned.rows, watched, k, c);
    }
    onRound(round);
    if (watched) {
      const now = loss(watched, watch!.y, objective);
      if (now < bestLoss - 1e-9) {
        bestLoss = now;
        bestRound = round;
      } else if (round - bestRound >= watch!.patience) break;
    } else bestRound = round;
  }
  trees.length = bestRound * k;
  return { model: { start, trees, scores: k }, bestRound, bestLoss };
}

/** Raw scores, `model.scores` per row. */
export function treeScores(model: TreeModel, features: BinnedFeature[], binned: Binned): Float64Array {
  const { start, trees, scores: k } = model;
  const out = new Float64Array(binned.rows * k);
  for (let i = 0; i < out.length; i++) out[i] = start[i % k]!;
  trees.forEach((tree, i) => addTree(tree, binned.bins, features, binned.rows, out, k, i % k));
  return out;
}
