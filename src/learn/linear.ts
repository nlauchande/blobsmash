/**
 * Straight-line models: ridge regression for numbers, logistic regression for
 * categories. They do better than trees on small tables and on simple trends.
 * Both are fitted with L-BFGS, which only needs the data twice per step, so
 * the one-switch-per-category columns never have to be written out in full.
 */
import type { Design, LinearFeature } from './encode';
import { scoresPerRow, softmax, startScores, type Objective } from './trees';

export interface LinearModel {
  /** width weights then a constant, once per score. */
  weights: Float64Array;
  width: number;
  scores: number;
  /** Regression works on a scaled target; these turn it back. */
  center: number;
  spread: number;
}

export function linearScores(model: LinearModel, features: LinearFeature[], design: Design): Float64Array {
  const out = new Float64Array(design.rows * model.scores);
  multiply(model.weights, model.width, model.scores, features, design, out);
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * model.spread + model.center;
  return out;
}

function multiply(w: Float64Array, width: number, k: number, features: LinearFeature[], design: Design, out: Float64Array) {
  const n = design.rows;
  for (let c = 0; c < k; c++) {
    const base = c * (width + 1);
    const constant = w[base + width]!;
    for (let i = 0; i < n; i++) out[i * k + c] = constant;
    features.forEach((feature, f) => {
      const col = design.columns[f]!;
      if (feature.categorical) {
        for (let i = 0; i < n; i++) {
          const at = col[i]!;
          if (at >= 0) out[i * k + c]! += w[base + at]!;
        }
      } else {
        const weight = w[base + feature.offset]!;
        for (let i = 0; i < n; i++) out[i * k + c]! += weight * col[i]!;
      }
    });
  }
}

/** `l2` is the total penalty (1 / C in scikit-learn's terms). */
export function fitLinear(
  design: Design,
  features: LinearFeature[],
  width: number,
  y: Float64Array,
  objective: Objective,
  l2: number,
  steps = 120,
): LinearModel {
  const n = design.rows;
  const k = scoresPerRow(objective);
  let [center, spread] = [0, 1];
  let target = y;
  if (objective.task === 'regression') {
    center = y.reduce((a, b) => a + b, 0) / n;
    spread = Math.sqrt(y.reduce((a, b) => a + (b - center) ** 2, 0) / n) || 1;
    target = y.map((v) => (v - center) / spread);
  }
  const size = (width + 1) * k;
  const scores = new Float64Array(n * k);
  const residual = new Float64Array(n * k);
  const row = new Float64Array(k);

  const evaluate = (w: Float64Array, grad: Float64Array): number => {
    multiply(w, width, k, features, design, scores);
    let total = 0;
    for (let i = 0; i < n; i++) {
      if (objective.task === 'regression') {
        const r = scores[i]! - target[i]!;
        residual[i] = r;
        total += 0.5 * r * r;
      } else if (k === 1) {
        const s = scores[i]!;
        total += Math.max(s, 0) - s * y[i]! + Math.log1p(Math.exp(-Math.abs(s)));
        residual[i] = 1 / (1 + Math.exp(-s)) - y[i]!;
      } else {
        for (let c = 0; c < k; c++) row[c] = scores[i * k + c]!;
        softmax(row);
        total -= Math.log(Math.max(row[y[i]!]!, 1e-300));
        for (let c = 0; c < k; c++) residual[i * k + c] = row[c]! - (y[i] === c ? 1 : 0);
      }
    }
    grad.fill(0);
    for (let c = 0; c < k; c++) {
      const base = c * (width + 1);
      features.forEach((feature, f) => {
        const col = design.columns[f]!;
        if (feature.categorical) {
          for (let i = 0; i < n; i++) {
            const at = col[i]!;
            if (at >= 0) grad[base + at]! += residual[i * k + c]!;
          }
        } else {
          let sum = 0;
          for (let i = 0; i < n; i++) sum += residual[i * k + c]! * col[i]!;
          grad[base + feature.offset]! += sum;
        }
      });
      let sum = 0;
      for (let i = 0; i < n; i++) sum += residual[i * k + c]!;
      grad[base + width] = sum;
      for (let j = 0; j < width; j++) {
        total += 0.5 * l2 * w[base + j]! ** 2;
        grad[base + j]! += l2 * w[base + j]!;
      }
    }
    for (let j = 0; j < size; j++) grad[j]! /= n;
    return total / n;
  };

  const begin = new Float64Array(size);
  if (objective.task === 'classification') startScores(y, objective).forEach((s, c) => (begin[c * (width + 1) + width] = s));
  return { weights: minimise(evaluate, begin, steps), width, scores: k, center, spread };
}

const dot = (a: Float64Array, b: Float64Array) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
};

/** L-BFGS with a backtracking line search. */
function minimise(evaluate: (w: Float64Array, grad: Float64Array) => number, start: Float64Array, steps: number): Float64Array {
  const size = start.length;
  const memory: { s: Float64Array; y: Float64Array; rho: number }[] = [];
  let w = start;
  let grad = new Float64Array(size);
  let value = evaluate(w, grad);
  for (let step = 0; step < steps; step++) {
    const direction = grad.map((v) => -v);
    const alphas: number[] = [];
    for (let m = memory.length - 1; m >= 0; m--) {
      const { s, y, rho } = memory[m]!;
      const alpha = rho * dot(s, direction);
      alphas[m] = alpha;
      for (let i = 0; i < size; i++) direction[i]! -= alpha * y[i]!;
    }
    const last = memory[memory.length - 1];
    const scale = last ? dot(last.s, last.y) / dot(last.y, last.y) : 1 / Math.max(1, Math.sqrt(dot(grad, grad)));
    for (let i = 0; i < size; i++) direction[i]! *= scale;
    memory.forEach(({ s, y, rho }, m) => {
      const beta = rho * dot(y, direction);
      for (let i = 0; i < size; i++) direction[i]! += (alphas[m]! - beta) * s[i]!;
    });
    const slope = dot(grad, direction);
    if (slope >= 0) break;
    let length = 1;
    let next = w;
    let nextGrad = grad;
    let nextValue = value;
    for (let attempt = 0; attempt < 25; attempt++, length /= 2) {
      const tryW = w.map((v, i) => v + length * direction[i]!);
      const tryGrad = new Float64Array(size);
      const tryValue = evaluate(tryW, tryGrad);
      if (tryValue <= value + 1e-4 * length * slope) {
        [next, nextGrad, nextValue] = [tryW, tryGrad, tryValue];
        break;
      }
    }
    if (next === w) break;
    const s = next.map((v, i) => v - w[i]!);
    const y = nextGrad.map((v, i) => v - grad[i]!);
    const sy = dot(s, y);
    if (sy > 1e-12) {
      memory.push({ s, y, rho: 1 / sy });
      if (memory.length > 10) memory.shift();
    }
    const improved = value - nextValue;
    w = next;
    grad = nextGrad as Float64Array<ArrayBuffer>;
    value = nextValue;
    if (improved < 1e-7 * Math.max(1, Math.abs(value))) break;
  }
  return w;
}
