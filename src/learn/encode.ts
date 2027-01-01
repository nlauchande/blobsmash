/**
 * Turns table columns into the numbers a model works on. An encoder is fitted
 * on the training rows only: the cut points, the categories it knows and the
 * middle value used for blanks never see the rows held back for testing.
 */
import type { ColumnSpec, Frame, FrameColumn } from './frame';

/** A number measured from a column: itself, or a part of a date. */
type Part = 'value' | 'month' | 'weekday' | 'day' | 'hour';

const DAY = 86_400;
const mod = (a: number, b: number) => ((a % b) + b) % b;

function partOf(seconds: number, part: Part): number {
  if (part === 'value' || Number.isNaN(seconds)) return seconds;
  if (part === 'hour') return mod(seconds, DAY) / 3600;
  // 1970-01-01 was a Thursday; Monday is 0.
  if (part === 'weekday') return mod(Math.floor(seconds / DAY) + 3, 7);
  const date = new Date(seconds * 1000);
  return part === 'month' ? date.getUTCMonth() + 1 : date.getUTCDate();
}

/** The numbers a column becomes: a date is split so "every December" can be learned. */
function partsOf(column: FrameColumn): Part[] {
  if (column.kind !== 'date') return ['value'];
  const withTime = (column.values as Float64Array).some((v) => !Number.isNaN(v) && mod(v, DAY) !== 0);
  return withTime ? ['value', 'month', 'weekday', 'day', 'hour'] : ['value', 'month', 'weekday', 'day'];
}

export const valuesOf = (column: FrameColumn, part: Part): Float64Array =>
  part === 'value' ? (column as { values: Float64Array }).values : (column as { values: Float64Array }).values.map((v) => partOf(v, part));

// ── For the trees: every value becomes one of up to 255 bins ────────────────

const MAX_BINS = 254;

export type BinnedFeature = { column: number } & (
  | { categorical: false; part: Part; cuts: Float64Array }
  | { categorical: true; known: Map<string, number> }
);

export interface Binned {
  rows: number;
  /** One byte per row and feature. The last bin of each feature means blank, or never seen in training. */
  bins: Uint8Array[];
}

export class BinEncoder {
  private constructor(
    readonly specs: ColumnSpec[],
    readonly features: BinnedFeature[],
  ) {}

  static fit(frame: Frame): BinEncoder {
    const features: BinnedFeature[] = [];
    frame.columns.forEach((column, index) => {
      if (column.kind === 'category') {
        features.push({ column: index, categorical: true, known: commonLevels(column, MAX_BINS, 1) });
      } else {
        for (const part of partsOf(column)) {
          features.push({ column: index, categorical: false, part, cuts: cutPoints(valuesOf(column, part)) });
        }
      }
    });
    return new BinEncoder(frame.columns.map(({ name, kind }) => ({ name, kind })), features);
  }

  /** An encoder fitted earlier, from a saved model. */
  static of = (specs: ColumnSpec[], features: BinnedFeature[]) => new BinEncoder(specs, features);

  /** How many bins a feature has, counting the one for blanks. */
  static size(feature: BinnedFeature): number {
    return (feature.categorical ? feature.known.size : feature.cuts.length + 1) + 1;
  }

  encode(frame: Frame): Binned {
    const bins = this.features.map((feature) => {
      const column = frame.columns[feature.column]!;
      const out = new Uint8Array(frame.rows);
      const blank = BinEncoder.size(feature) - 1;
      if (feature.categorical) {
        const { codes, levels } = column as Extract<FrameColumn, { kind: 'category' }>;
        const map = Int32Array.from(levels, (level) => feature.known.get(level) ?? blank);
        for (let i = 0; i < out.length; i++) out[i] = codes[i]! < 0 ? blank : map[codes[i]!]!;
        return out;
      }
      const values = valuesOf(column, feature.part);
      const { cuts } = feature;
      for (let i = 0; i < out.length; i++) {
        const v = values[i]!;
        if (Number.isNaN(v)) {
          out[i] = blank;
          continue;
        }
        let low = 0;
        let high = cuts.length;
        while (low < high) {
          const mid = (low + high) >> 1;
          if (v <= cuts[mid]!) high = mid;
          else low = mid + 1;
        }
        out[i] = low;
      }
      return out;
    });
    return { rows: frame.rows, bins };
  }
}

/** The most common categories, most common first, that appear at least `least` times. */
function commonLevels(column: Extract<FrameColumn, { kind: 'category' }>, most: number, least: number): Map<string, number> {
  const counts = new Float64Array(column.levels.length);
  for (const code of column.codes) if (code >= 0) counts[code]!++;
  const order = Array.from(counts.keys())
    .filter((code) => counts[code]! >= least)
    .sort((a, b) => counts[b]! - counts[a]! || a - b)
    .slice(0, most);
  return new Map(order.map((code, i) => [column.levels[code]!, i]));
}

/** Values halfway between neighbours, spread so each bin holds about as many rows. */
function cutPoints(values: Float64Array): Float64Array {
  const sorted = values.filter((v) => !Number.isNaN(v)).sort();
  const distinct: number[] = [];
  for (const v of sorted) {
    if (v !== distinct[distinct.length - 1]) distinct.push(v);
    if (distinct.length > MAX_BINS) break;
  }
  const cuts: number[] = [];
  if (distinct.length <= MAX_BINS) {
    for (let i = 1; i < distinct.length; i++) cuts.push(distinct[i - 1]! + (distinct[i]! - distinct[i - 1]!) / 2);
  } else {
    for (let b = 1; b < MAX_BINS; b++) {
      const at = Math.floor((b * sorted.length) / MAX_BINS);
      const [low, high] = [sorted[at - 1]!, sorted[at]!];
      const cut = low + (high - low) / 2;
      if (cut !== cuts[cuts.length - 1] && low !== sorted[sorted.length - 1]) cuts.push(cut);
    }
  }
  return Float64Array.from(cuts);
}

// ── For the straight-line models: scaled numbers and one switch per category ─

export type LinearFeature = { column: number; offset: number; size: number } & (
  | { categorical: false; part: Part; middle: number; mean: number; spread: number }
  | { categorical: true; known: Map<string, number> }
);

export interface Design {
  rows: number;
  /** Per feature: scaled values, or the switch that is on (-1 for none). */
  columns: (Float64Array | Int32Array)[];
}

/** Scaled numbers are kept within this many spreads, so one wild value can't run away with a prediction. */
const LIMIT = 6;

export class LinearEncoder {
  private constructor(
    readonly features: LinearFeature[],
    readonly width: number,
  ) {}

  /** An encoder fitted earlier, from a saved model. */
  static of = (features: LinearFeature[], width: number) => new LinearEncoder(features, width);

  static fit(frame: Frame): LinearEncoder {
    const features: LinearFeature[] = [];
    let width = 0;
    frame.columns.forEach((column, index) => {
      if (column.kind === 'category') {
        const known = commonLevels(column, 100, 3);
        features.push({ column: index, categorical: true, known, offset: width, size: known.size });
        width += known.size;
        return;
      }
      for (const part of partsOf(column)) {
        const values = valuesOf(column, part);
        const present = values.filter((v) => !Number.isNaN(v)).sort();
        if (present.length === 0) continue;
        const middle = present[present.length >> 1]!;
        let sum = 0;
        for (const v of values) sum += Number.isNaN(v) ? middle : v;
        const mean = sum / values.length;
        let square = 0;
        for (const v of values) square += ((Number.isNaN(v) ? middle : v) - mean) ** 2;
        const spread = Math.sqrt(square / values.length) || 1;
        features.push({ column: index, categorical: false, part, middle, mean, spread, offset: width, size: 1 });
        width += 1;
        if (present.length < values.length) {
          // Whether the cell was blank is information too.
          features.push({ column: index, categorical: true, known: new Map([[BLANK, 0]]), offset: width, size: 1 });
          width += 1;
        }
      }
    });
    return new LinearEncoder(features, width);
  }

  encode(frame: Frame): Design {
    const columns = this.features.map((feature) => {
      const column = frame.columns[feature.column]!;
      if (!feature.categorical) {
        return valuesOf(column, feature.part).map((v) => {
          const z = ((Number.isNaN(v) ? feature.middle : v) - feature.mean) / feature.spread;
          return Math.max(-LIMIT, Math.min(LIMIT, z));
        });
      }
      if (column.kind !== 'category') return Int32Array.from(column.values, (v) => (Number.isNaN(v) ? feature.offset : -1));
      const map = Int32Array.from(column.levels, (level) => {
        const at = feature.known.get(level);
        return at === undefined ? -1 : feature.offset + at;
      });
      return column.codes.map((code) => (code < 0 ? -1 : map[code]!));
    });
    return { rows: frame.rows, columns };
  }
}

const BLANK = '\u0000blank';
