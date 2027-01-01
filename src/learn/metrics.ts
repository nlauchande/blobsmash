/** How good a set of guesses is, always next to the simplest possible way of guessing. */

export interface ClassScores {
  label: string;
  /** Test rows whose real answer is this. */
  rows: number;
  /** Test rows the model gave this answer. */
  guessed: number;
  /** Of those guesses, the share that were right (precision). */
  rightWhenGuessed: number;
  /** Of the real ones, the share the model found (recall). */
  found: number;
  f1: number;
}

export interface ClassificationReport {
  task: 'classification';
  testRows: number;
  accuracy: number;
  /** 95% range for the accuracy, given how few or many rows it was tested on (Wilson). */
  accuracyRange: [number, number];
  /** F1 averaged over the answers, each counting the same however rare. */
  f1: number;
  /** Rows: the real answer. Columns: the model's. Both in the order of `classes`. */
  confusion: number[][];
  classes: ClassScores[];
  baseline: { label: string; accuracy: number; f1: number };
}

export interface RegressionReport {
  task: 'regression';
  testRows: number;
  r2: number;
  mae: number;
  maeRange: [number, number];
  baseline: { value: number; mae: number; r2: number };
  /** Up to 400 test rows as [real, guessed], for the picture. */
  sample: [number, number][];
}

export type Report = ClassificationReport | RegressionReport;

/** The parts of a report that say nothing about single rows: what a saved model keeps. */
export type Score = Omit<ClassificationReport, 'confusion' | 'classes'> | Omit<RegressionReport, 'sample'>;

/** 95% Wilson interval for `right` out of `n`. */
export function wilson(right: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = right / n;
  const middle = p + (z * z) / (2 * n);
  const reach = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const scale = 1 + (z * z) / n;
  return [Math.max(0, (middle - reach) / scale), Math.min(1, (middle + reach) / scale)];
}

const share = (a: number, b: number) => (b === 0 ? 0 : a / b);

/** `real` and `guessed` hold positions in `labels`; `usual` is the most common answer in the training rows. */
export function classificationReport(real: ArrayLike<number>, guessed: ArrayLike<number>, labels: string[], usual: number): ClassificationReport {
  const n = real.length;
  const confusion = labels.map(() => labels.map(() => 0));
  for (let i = 0; i < n; i++) confusion[real[i]!]![guessed[i]!]!++;
  const classes = labels.map((label, c) => {
    const right = confusion[c]![c]!;
    const rows = confusion[c]!.reduce((a, b) => a + b, 0);
    const times = confusion.reduce((a, line) => a + line[c]!, 0);
    return { label, rows, guessed: times, rightWhenGuessed: share(right, times), found: share(right, rows), f1: share(2 * right, rows + times) };
  });
  const right = classes.reduce((a, _, c) => a + confusion[c]![c]!, 0);
  // Like scikit-learn's macro F1: over the answers that occur in the test rows or the guesses.
  const occurring = classes.filter((c) => c.rows + c.guessed > 0);
  const usualRows = classes[usual]!.rows;
  const realCount = classes.filter((c, i) => c.rows > 0 || i === usual).length;
  return {
    task: 'classification',
    testRows: n,
    accuracy: share(right, n),
    accuracyRange: wilson(right, n),
    f1: share(occurring.reduce((a, c) => a + c.f1, 0), occurring.length),
    confusion,
    classes,
    baseline: { label: labels[usual]!, accuracy: share(usualRows, n), f1: share(share(2 * usualRows, usualRows + n), realCount) },
  };
}

export function medianOf(values: Float64Array): number {
  const sorted = values.slice().sort();
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The baseline always guesses the middle (median) training value: the best constant guess for average error. */
export function regressionReport(real: Float64Array, guessed: Float64Array, trained: Float64Array): RegressionReport {
  const n = real.length;
  const mean = real.reduce((a, b) => a + b, 0) / n;
  const usual = medianOf(trained);
  let [total, left, off, offSquared, usualOff, usualLeft] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const miss = Math.abs(real[i]! - guessed[i]!);
    total += (real[i]! - mean) ** 2;
    left += miss * miss;
    off += miss;
    offSquared += miss * miss;
    usualOff += Math.abs(real[i]! - usual);
    usualLeft += (real[i]! - usual) ** 2;
  }
  const mae = off / n;
  const reach = 1.96 * Math.sqrt(Math.max(0, offSquared / n - mae * mae) / n);
  const step = Math.max(1, Math.ceil(n / 400));
  const sample: [number, number][] = [];
  for (let i = 0; i < n; i += step) sample.push([real[i]!, guessed[i]!]);
  return {
    task: 'regression',
    testRows: n,
    r2: total === 0 ? 0 : 1 - left / total,
    mae,
    maeRange: [Math.max(0, mae - reach), mae + reach],
    baseline: { value: usual, mae: usualOff / n, r2: total === 0 ? 0 : 1 - usualLeft / total },
    sample,
  };
}
