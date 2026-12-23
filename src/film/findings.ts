/**
 * Looks for real findings in a model: a change of direction, a sudden new
 * level, one odd period, one group behind the change, two groups trading
 * places, a season. Each one is scored by its size, and has to survive a simple
 * check before it may be told. Nothing here writes sentences (see story.ts).
 */
import type { Model } from './model';
import { fromDay } from './values';

export type Verdict = { passed: boolean; score: number; why: string };

export type Finding = Verdict &
  (
    | { kind: 'turn'; at: number; up: boolean; held: number[] }
    | { kind: 'bend'; at: number; up: boolean; flatFirst: boolean; held: number[] }
    | { kind: 'step'; at: number; up: boolean; held: number[] }
    | { kind: 'trend'; up: boolean; held: number[] }
    | { kind: 'spike'; at: number; up: boolean; topRow?: number }
    | { kind: 'driver'; split: number; group: number; up: boolean; window: number; restOpposite: boolean }
    | { kind: 'offset'; split: number; riser: number; faller: number; window: number }
    | { kind: 'crossover'; split: number; riser: number; leader: number; at: number; held: number[]; led: boolean; both: boolean; window: number }
    | { kind: 'season'; peak: number; index: number[]; years: number[]; heldYears: number[] }
    | { kind: 'weekday'; day: number; up: boolean; index: number[] }
    | { kind: 'dominant'; split: number; group: number }
    | { kind: 'gap'; split: number; group: number; up: boolean }
  );
export type Kind = Finding['kind'];

export interface Search {
  findings: Finding[];
  /** Kinds that could not be looked for, and why. */
  impossible: { kind: Kind; why: string }[];
}

// ── Small statistics ────────────────────────────────────────────────────────

export const mean = (xs: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < xs.length; i++) sum += xs[i]!;
  return xs.length ? sum / xs.length : NaN;
};
export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length === 0 ? NaN : s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2;
};
const variance = (xs: number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : 0;
};

/** The same dice every time, so a file always gives the same film. */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The measure per period, for the rows that pass; null where there are none. */
export function seriesOf(model: Model, keep?: (row: number) => boolean): (number | null)[] {
  const n = model.time?.starts.length ?? 1;
  const sum = new Array<number>(n).fill(0);
  const count = new Array<number>(n).fill(0);
  for (let i = 0; i < model.value.length; i++) {
    if (keep && !keep(i)) continue;
    sum[model.period[i]!]! += model.value[i]!;
    count[model.period[i]!]!++;
  }
  return sum.map((s, i) => (count[i] ? (model.agg === 'mean' ? s / count[i]! : s) : null));
}

// ── Shapes a line can have ──────────────────────────────────────────────────

/** Least squares on two or three columns, by the normal equations. */
function fit(columns: number[][], y: number[]): { b: number[]; sse: number } {
  const k = columns.length;
  const m = columns.map((ci) => [...columns.map((cj) => ci.reduce((s, v, r) => s + v * cj[r]!, 0)), ci.reduce((s, v, r) => s + v * y[r]!, 0)]);
  for (let i = 0; i < k; i++) {
    let p = i;
    for (let r = i + 1; r < k; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[p]![i]!)) p = r;
    [m[i], m[p]] = [m[p]!, m[i]!];
    if (Math.abs(m[i]![i]!) < 1e-12) return { b: new Array<number>(k).fill(0), sse: Infinity };
    for (let r = 0; r < k; r++) {
      if (r === i) continue;
      const f = m[r]![i]! / m[i]![i]!;
      for (let c = i; c <= k; c++) m[r]![c]! -= f * m[i]![c]!;
    }
  }
  const b = m.map((row, i) => row[k]! / row[i]!);
  const sse = y.reduce((s, v, r) => s + (v - b.reduce((t, bi, i) => t + bi * columns[i]![r]!, 0)) ** 2, 0);
  return { b, sse };
}

interface Shape {
  name: 'flat' | 'line' | 'curve' | 'step' | 'hinge';
  bic: number;
  at: number;
  /** Fitted value at each point. */
  fitted: number[];
}

/** Which simple shape describes the points best, paying a price for each extra part. */
export function bestShape(x: number[], y: number[]): { best: Shape; flat: Shape } {
  const n = y.length;
  const scale = mean(y.map(Math.abs)) || 1;
  // A floor under the error, so perfectly smooth data doesn't reward tiny kinks.
  const bic = (sse: number, k: number) => n * Math.log(Math.max(sse / n, (scale * 0.004) ** 2)) + k * Math.log(n);
  const one = y.map(() => 1);
  const m = mean(y);
  const flat: Shape = { name: 'flat', at: 0, fitted: one.map(() => m), bic: bic(y.reduce((s, v) => s + (v - m) ** 2, 0), 1) };
  const shapes: Shape[] = [flat];
  const line = fit([one, x], y);
  shapes.push({ name: 'line', at: 0, fitted: x.map((v) => line.b[0]! + line.b[1]! * v), bic: bic(line.sse, 2) });
  if (y.every((v) => v > 0)) {
    const logs = fit([one, x], y.map(Math.log));
    const fitted = x.map((v) => Math.exp(logs.b[0]! + logs.b[1]! * v));
    shapes.push({ name: 'curve', at: 0, fitted, bic: bic(y.reduce((s, v, i) => s + (v - fitted[i]!) ** 2, 0), 2) });
  }
  let step: Shape | undefined;
  let hinge: Shape | undefined;
  const edge = Math.max(2, Math.round(n * 0.1));
  for (let k = edge; k <= n - edge; k++) {
    const [a, b] = [mean(y.slice(0, k)), mean(y.slice(k))];
    const sse = y.reduce((s, v, i) => s + (v - (i < k ? a : b)) ** 2, 0);
    const shape: Shape = { name: 'step', at: k, fitted: y.map((_, i) => (i < k ? a : b)), bic: bic(sse, 4) };
    if (!step || shape.bic < step.bic) step = shape;
    if (k > n - edge - 1) continue;
    const bent = x.map((v) => Math.max(0, v - x[k]!));
    const h = fit([one, x, bent], y);
    const bend: Shape = { name: 'hinge', at: k, fitted: x.map((v, i) => h.b[0]! + h.b[1]! * v + h.b[2]! * bent[i]!), bic: bic(h.sse, 5) };
    if (!hinge || bend.bic < hinge.bic) hinge = bend;
  }
  if (step) shapes.push(step);
  if (hinge) shapes.push(hinge);
  // The simplest shape within a hair of the best one wins.
  const top = Math.min(...shapes.map((s) => s.bic));
  const order: Shape['name'][] = ['flat', 'line', 'curve', 'step', 'hinge'];
  const near = shapes.filter((s) => s.bic <= top + (s.name === 'flat' ? 6 : 3)).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return { best: near[0]!, flat };
}

type Told = { kind: 'turn' | 'bend' | 'step' | 'trend'; up: boolean; flatFirst: boolean; at: number; effect: number } | undefined;

/** What a shape says in words, or nothing when it moves too little to mention. */
function reading(x: number[], y: number[]): Told {
  const { best } = bestShape(x, y);
  if (best.name === 'flat') return undefined;
  const scale = mean(y.map(Math.abs)) || 1;
  const noise = Math.sqrt(mean(y.map((v, i) => (v - best.fitted[i]!) ** 2)));
  const n = y.length;
  const [f0, fk, fn] = [best.fitted[0]!, best.fitted[Math.min(best.at, n - 1)]!, best.fitted[n - 1]!];
  if (best.name === 'step') {
    const effect = Math.abs(fn - f0) / scale;
    return effect >= 0.1 && Math.abs(fn - f0) > 1.5 * noise ? { kind: 'step', up: fn > f0, flatFirst: true, at: best.at, effect } : undefined;
  }
  if (best.name === 'hinge') {
    const [a, b] = [fk - f0, fn - fk];
    const big = (d: number) => Math.abs(d) / scale >= 0.1 && Math.abs(d) > 1.5 * noise;
    if (big(a) && big(b) && a * b < 0) return { kind: 'turn', up: a > 0, flatFirst: false, at: best.at, effect: Math.min(Math.abs(a), Math.abs(b)) / scale };
    // Per period, one side has to be much steeper for the bend to be the story.
    const [ra, rb] = [Math.abs(a) / Math.max(1, best.at), Math.abs(b) / Math.max(1, n - 1 - best.at)];
    if (big(b) && rb > 4 * ra) return { kind: 'bend', up: b > 0, flatFirst: true, at: best.at, effect: (0.8 * Math.abs(b)) / scale };
    if (big(a) && ra > 4 * rb) return { kind: 'bend', up: a > 0, flatFirst: false, at: best.at, effect: (0.8 * Math.abs(a)) / scale };
  }
  const effect = Math.abs(fn - f0) / scale;
  return effect >= 0.12 && Math.abs(fn - f0) > 1.5 * noise ? { kind: 'trend', up: fn > f0, flatFirst: false, at: 0, effect } : undefined;
}

const sized = (effect: number, half: number) => 1 - Math.exp((-effect * Math.LN2) / half);

// ── The search ──────────────────────────────────────────────────────────────

export function search(model: Model): Search {
  const findings: Finding[] = [];
  const impossible: Search['impossible'] = [];
  const { time } = model;

  if (!time) {
    for (const kind of ['turn', 'step', 'spike', 'driver', 'crossover', 'season'] as const) impossible.push({ kind, why: 'The file has no date column with enough different dates.' });
  } else {
    const all = seriesOf(model);
    const x: number[] = [];
    const y: number[] = [];
    all.forEach((v, i) => {
      if (v === null) return;
      x.push(i);
      y.push(v);
    });
    if (y.length < 8) {
      for (const kind of ['turn', 'step', 'spike', 'season'] as const) impossible.push({ kind, why: `Only ${y.length} full ${time.grain}s: too few to call a shape.` });
    } else {
      const spike = findSpike(model, x, y);
      if (spike) findings.push(spike);
      const calm = [...y];
      if (spike?.passed) calm[x.indexOf(spike.at)] = expected(y, x.indexOf(spike.at));
      const season = findSeason(model, x, calm);
      if (typeof season === 'string') impossible.push({ kind: 'season', why: season });
      else if (season) findings.push(season);
      // Take the season out before judging the shape, or every winter looks like a turn.
      const steady = season && typeof season !== 'string' && season.passed ? calm.map((v, i) => v / season.index[place(model, x[i]!)]!) : calm;
      const shape = findShape(x, steady, model);
      if (shape && !endsAgree(model, all, shape, steady !== calm)) Object.assign(shape, { passed: false, why: `The line as a whole says so, but its first or last ${time.grain} says otherwise.` });
      if (shape) findings.push(shape);
    }
    const weekday = findWeekday(model);
    if (weekday) findings.push(weekday);
  }

  if (model.splits.length === 0) {
    for (const kind of ['driver', 'crossover', 'dominant'] as const) if (!impossible.some((i) => i.kind === kind)) impossible.push({ kind, why: 'The file has no column that splits the rows into a few groups.' });
  }
  const seasonal = findings.some((f) => f.kind === 'season' && f.passed);
  model.splits.forEach((_, split) => {
    if (time) {
      if (model.agg !== 'mean') findings.push(...findDriver(model, split, seasonal));
      const cross = findCrossover(model, split, seasonal);
      if (cross) findings.push(cross);
    }
    const level = model.agg === 'mean' ? findGap(model, split) : findDominant(model, split);
    if (level) findings.push(level);
  });

  // One group passing another that stood still is really the story of the one that moved.
  for (const f of findings) {
    if (f.kind !== 'crossover' || f.both) continue;
    const mover = findings.find((o) => o.kind === 'driver' && o.passed && o.split === f.split && (o.group === f.riser || o.group === f.leader));
    if (mover) f.score = Math.min(f.score, mover.score - 0.01);
  }
  findings.sort((a, b) => Number(b.passed) - Number(a.passed) || b.score - a.score);
  return { findings, impossible };
}

/** What a point should be, going by its neighbours. */
function expected(y: number[], i: number): number {
  const around: number[] = [];
  for (let d = 1; around.length < 6 && d < y.length; d++) {
    if (i - d >= 0) around.push(y[i - d]!);
    if (i + d < y.length) around.push(y[i + d]!);
  }
  return median(around.slice(0, 6));
}

function findSpike(model: Model, x: number[], y: number[]): Extract<Finding, { kind: 'spike' }> | undefined {
  const exp = y.map((_, i) => expected(y, i));
  const off = y.map((v, i) => v - exp[i]!);
  const scale = mean(y.map(Math.abs)) || 1;
  const sigma = Math.max(1.4826 * median(off.map(Math.abs)), scale * 0.02);
  let at = 0;
  off.forEach((v, i) => {
    if (Math.abs(v) > Math.abs(off[at]!)) at = i;
  });
  const size = Math.abs(off[at]!) / Math.max(Math.abs(exp[at]!), scale * 0.2);
  const z = Math.abs(off[at]!) / sigma;
  const edge = at === 0 || at === y.length - 1;
  // A real spike comes back down: both neighbours sit near the usual level.
  const back = [at - 1, at + 1].filter((i) => i >= 0 && i < y.length).every((i) => Math.abs(y[i]! - exp[at]!) < 0.5 * Math.abs(off[at]!));
  if (size < 0.2 || z < 3.5) return undefined;
  const base = { kind: 'spike' as const, at: x[at]!, up: off[at]! > 0 };
  const score = sized(size, 0.45);
  if (z < (edge ? 8 : 6) || size < 0.35) return { ...base, passed: false, score, why: `The furthest ${model.time!.grain} is not far enough outside the usual ups and downs.` };
  if (!back) return { ...base, passed: false, score, why: `The furthest ${model.time!.grain} is part of a longer move, not on its own.` };
  // Odd beside its neighbours is not odd in the file: it has to stand further from a typical period than any other does.
  const rest = y.filter((_, i) => i !== at);
  const typical = median(rest);
  const reach = Math.max(...rest.map((v) => (base.up ? v - typical : typical - v)));
  const own = base.up ? y[at]! - typical : typical - y[at]!;
  if (own <= reach * 1.05 || (edge && own <= 1.5 * Math.max(...rest.map((v) => Math.abs(v - typical))))) return { ...base, passed: false, score, why: `The furthest ${model.time!.grain} stands out from the ones beside it, but not from the whole file.` };
  // A low point where some cells are blank may only be missing data.
  if (base.up === false && model.agg === 'sum' && model.blanks?.[x[at]!]) return { ...base, passed: false, score, why: `Some rows in that ${model.time!.grain} have no number, so the drop may only be a gap in the file.` };
  // The same calendar month standing out in another year is a season, not a surprise.
  if (model.time!.grain === 'month' && y.length >= 18) {
    const twin = y.some((_, i) => i !== at && (x[i]! - x[at]!) % 12 === 0 && off[i]! / off[at]! > 0.4);
    if (twin) return { ...base, passed: false, score, why: 'The same month stands out in another year too, so it looks like a season.' };
  }
  // Is it one single row?
  let topRow: number | undefined;
  if (model.agg === 'sum' && off[at]! > 0) {
    let best = -Infinity;
    for (let r = 0; r < model.value.length; r++) {
      if (model.period[r] === x[at] && model.value[r]! > best) {
        best = model.value[r]!;
        topRow = r;
      }
    }
    if (best < 0.5 * off[at]!) topRow = undefined;
  }
  return { ...base, passed: true, score, why: 'It stands far outside the usual ups and downs, and the periods on both sides are normal.', ...(topRow !== undefined && { topRow }) };
}

const place = (model: Model, period: number) => {
  const m = fromDay(model.time!.starts[period]!).getUTCMonth();
  return model.time!.grain === 'quarter' ? Math.floor(m / 3) : m;
};
const yearOf = (model: Model, period: number) => fromDay(model.time!.starts[period]!).getUTCFullYear();

function findSeason(model: Model, x: number[], y: number[]): Extract<Finding, { kind: 'season' }> | string | undefined {
  const { grain, noYear } = model.time!;
  const length = grain === 'month' ? 12 : grain === 'quarter' ? 4 : 0;
  if (!length || noYear) return `A season needs months or quarters over at least two years.`;
  if (y.length < length * 2 || y.length < 12) return 'A season needs at least two full years to compare.';
  if (y.some((v) => v <= 0)) return undefined;
  const { best } = bestShape(x, y);
  const base = best.fitted.every((v) => v > 0) ? best.fitted : y.map(() => mean(y));
  const ratio = y.map((v, i) => v / base[i]!);
  const slots = x.map((p) => place(model, p));
  const explained = (order: number[]) => {
    const sum = new Array<number>(length).fill(0);
    const n = new Array<number>(length).fill(0);
    order.forEach((s, i) => {
      sum[s]! += ratio[i]!;
      n[s]!++;
    });
    const index = sum.map((s, k) => (n[k] ? s / n[k]! : 1));
    const m = mean(ratio);
    const total = ratio.reduce((s, r) => s + (r - m) ** 2, 0);
    const left = ratio.reduce((s, r, i) => s + (r - index[order[i]!]!) ** 2, 0);
    return { index, r2: total > 0 ? 1 - left / total : 0 };
  };
  const { index, r2 } = explained(slots);
  let peak = 0;
  index.forEach((v, k) => {
    if (v > index[peak]!) peak = k;
  });
  const swing = Math.max(...index) - Math.min(...index);
  // Shuffled months should almost never line up this well.
  const roll = dice(16);
  let luckier = 0;
  for (let t = 0; t < 300; t++) {
    const order = [...slots];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    if (explained(order).r2 >= r2) luckier++;
  }
  // The top month has to come out near the top in every full year.
  const years = [...new Set(x.map((p) => yearOf(model, p)))].filter((yr) => x.filter((p) => yearOf(model, p) === yr).length === length);
  const heldYears = years.filter((yr) => {
    const inYear = x.map((p, i) => ({ p, r: ratio[i]! })).filter(({ p }) => yearOf(model, p) === yr);
    const rank = inYear.filter(({ r }) => r > inYear.find(({ p }) => place(model, p) === peak)!.r).length;
    return rank === 0;
  });
  const finding = { kind: 'season' as const, peak, index, years, heldYears, score: 0.9 * sized(swing, 0.35) };
  if (swing < 0.15) return { ...finding, passed: false, why: 'The same months do not differ enough from year to year averages.' };
  if (luckier > 1 || r2 < 0.45) return { ...finding, passed: false, why: 'Shuffled months line up almost as well, so there is no steady season.' };
  if (years.length < 2 || heldYears.length < Math.ceil(years.length * 0.75)) return { ...finding, passed: false, why: 'The top month changes from year to year.' };
  return { ...finding, passed: true, why: 'The same month tops every full year, or nearly, and shuffled months do not line up like this.' };
}

function findShape(x: number[], y: number[], model: Model): Finding | undefined {
  const told = reading(x, y);
  if (!told) return undefined;
  // Leave each period out in turn: a real shape doesn't hang on one of them.
  const held = x.filter((_, i) => {
    const again = reading(x.filter((_, j) => j !== i), y.filter((_, j) => j !== i));
    return again?.kind === told.kind && again.up === told.up && again.flatFirst === told.flatFirst && Math.abs(again.at - told.at) <= Math.max(2, x.length * 0.12);
  });
  const passed = held.length >= x.length * 0.8;
  const weight = told.kind === 'trend' ? 0.62 : told.kind === 'bend' ? 0.9 : 1;
  const base = {
    passed,
    // A price that moves by a tenth is news; a monthly total that does is not.
    score: weight * sized(told.effect, model.agg === 'mean' ? 0.18 : 0.35),
    held,
    up: told.up,
    why: passed
      ? `The shape stays the same when any one ${model.time!.grain} is left out.`
      : `The shape changes when a single ${model.time!.grain} is left out, so it rests on too little.`,
  };
  const at = x[told.at]!;
  if (told.kind === 'trend') return { ...base, kind: 'trend' };
  if (told.kind === 'bend') return { ...base, kind: 'bend', at, flatFirst: told.flatFirst };
  return { ...base, kind: told.kind, at };
}

/** The highest or lowest period near where a line turns: the one the film points at. */
export function turnAt(series: (number | null)[], at: number, up: boolean): number {
  const n = series.length;
  const reach = Math.max(1, Math.round(n * 0.1));
  let best = -1;
  for (let i = Math.max(1, at - reach); i <= Math.min(n - 2, at + reach); i++) {
    const v = series[i];
    if (v === null || v === undefined) continue;
    if (best < 0 || (up ? v > series[best]! : v < series[best]!)) best = i;
  }
  return best < 0 ? at : best;
}

/** The film shows real figures, not the fitted line, so those have to go the way the story goes. */
function endsAgree(model: Model, series: (number | null)[], f: Finding, seasonal: boolean): boolean {
  if (f.kind !== 'turn' && f.kind !== 'trend') return true;
  const last = series.length - 1;
  const w = windowOf(model, true);
  const around = (from: number) => mean(real(series.slice(from, from + w)));
  const [a, b] = seasonal ? [around(0), around(last - w + 1)] : [series[0]!, series[last]!];
  const least = 0.05 * mean(real(series).map(Math.abs));
  const up = f.up ? 1 : -1;
  if (f.kind === 'trend') return (b - a) * up > least;
  const m = seasonal ? around(Math.max(0, Math.min(last + 1 - w, f.at - (w >> 1)))) : series[turnAt(series, f.at, f.up)]!;
  return (m - a) * up > least && (m - b) * up > least;
}

function findWeekday(model: Model): Finding | undefined {
  if (!model.day || model.time!.grain === 'quarter' || model.time!.grain === 'year') return undefined;
  const sums = new Map<number, [sum: number, n: number]>();
  model.day.forEach((d, i) => {
    const cell = sums.get(d) ?? [0, 0];
    cell[0] += model.value[i]!;
    cell[1]++;
    sums.set(d, cell);
  });
  const days = [...sums].sort((a, b) => a[0] - b[0]).map(([d, [s, n]]) => ({ d, w: (fromDay(d).getUTCDay() + 6) % 7, v: model.agg === 'mean' ? s / n : s }));
  if (days.length < 35) return undefined;
  const slots = days.map((d) => d.w);
  if (new Set(slots).size < 5) return undefined;
  const total = mean(days.map((d) => d.v));
  if (!(total > 0)) return undefined;
  const indexOf = (some: typeof days, order: number[]) => {
    const sum = new Array<number>(7).fill(0);
    const n = new Array<number>(7).fill(0);
    some.forEach(({ v }, i) => {
      sum[order[i]!]! += v;
      n[order[i]!]!++;
    });
    return sum.map((s, k) => (n[k]! >= 2 ? s / n[k]! / total : 0));
  };
  const index = indexOf(days, slots);
  const known = index.map((v, k) => ({ v, k })).filter(({ v }) => v > 0).sort((a, b) => b.v - a.v);
  if (known.length < 5) return undefined;
  // The day furthest from the others, whether it is the busy one or the quiet one.
  const usual = median(known.map(({ v }) => v));
  const up = known[0]!.v - usual >= usual - known[known.length - 1]!.v;
  const [odd, next] = up ? [known[0]!, known[1]!] : [known[known.length - 1]!, known[known.length - 2]!];
  const off = Math.abs(odd.v - usual) / usual;
  const roll = dice(7);
  let luckier = 0;
  for (let t = 0; t < 300; t++) {
    const order = [...slots];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const shuffled = indexOf(days, order).filter((v) => v > 0);
    if (Math.max(...shuffled.map((v) => Math.abs(v - usual) / usual)) >= off) luckier++;
  }
  const half = days.length >> 1;
  const halves = [days.slice(0, half), days.slice(half)].every((part) => {
    const own = indexOf(part, part.map((d) => d.w)).map((v, k) => ({ v, k })).filter(({ v }) => v > 0);
    return own.length > 0 && own.reduce((m, x) => ((up ? x.v > m.v : x.v < m.v) ? x : m)).k === odd.k;
  });
  const base = { kind: 'weekday' as const, day: odd.k, up, index, score: 0.85 * sized(off, 0.35) };
  if (off < 0.2 || luckier > 1) return off >= 0.12 ? { ...base, passed: false, why: 'No day of the week stands out by more than luck would give.' } : undefined;
  if (!halves || Math.abs(odd.v - next.v) < 0.08 * usual) return { ...base, passed: false, why: 'The odd day of the week is not the same in both halves of the file.' };
  return { ...base, passed: true, why: 'The same day stands out in both halves of the file.' };
}

// ── Groups ──────────────────────────────────────────────────────────────────

/** Each group's series; for sums, a period with rows but none for this group is a real zero. */
function groupSeries(model: Model, split: number): (number | null)[][] {
  const { of, names } = model.splits[split]!;
  const all = seriesOf(model);
  return names.map((_, g) => seriesOf(model, (r) => of[r] === g).map((v, i) => (v === null && model.agg !== 'mean' && all[i] !== null ? 0 : v)));
}

/** How many periods to compare at each end: a third, or a whole year when there is a season. */
export function windowOf(model: Model, seasonal: boolean): number {
  const n = model.time!.starts.length;
  const year = model.time!.grain === 'month' ? 12 : model.time!.grain === 'quarter' ? 4 : 0;
  if (seasonal && year && n >= year * 2) return year;
  return Math.max(2, Math.min(12, Math.floor(n / 3)));
}

const real = (xs: (number | null)[]) => xs.filter((v): v is number => v !== null);
const spread = (a: number[], b: number[]) => Math.sqrt(variance(a) / Math.max(1, a.length) + variance(b) / Math.max(1, b.length));

function findDriver(model: Model, split: number, seasonal: boolean): Finding[] {
  const series = groupSeries(model, split);
  const total = seriesOf(model);
  const n = total.length;
  if (n < 6 || series.length < 2) return [];
  const w = windowOf(model, seasonal);
  const ends = (s: (number | null)[], pick = (_: number) => true) => {
    const a = real(s.slice(0, w).filter((_, i) => pick(i)));
    const b = real(s.slice(n - w).filter((_, i) => pick(i)));
    return { a: mean(a), b: mean(b), d: mean(b) - mean(a), se: spread(a, b) };
  };
  const whole = ends(total);
  if (!(whole.a > 0)) return [];
  const moves = series.map((s) => ends(s));
  const grew = whole.d / whole.a;
  const out: Finding[] = [];

  if (Math.abs(grew) >= 0.1) {
    const sign = Math.sign(whole.d);
    const order = moves.map((m, g) => ({ g, share: m.d / whole.d, base: m.a / whole.a, m })).sort((a, b) => b.share - a.share);
    const [top, next] = [order[0]!, order[1]!];
    const rest = whole.d - top.m.d;
    const restOpposite = rest * sign < -0.03 * whole.a;
    const lift = top.share - top.base;
    const base = {
      kind: 'driver' as const,
      split,
      group: top.g,
      up: sign > 0,
      window: w,
      restOpposite,
      score: (restOpposite ? 1.05 : 0.95) * sized(Math.abs(grew) * Math.min(1.6, top.share), 0.2),
    };
    if (top.share < 0.6 || next.share > 0.5 * top.share) {
      if (top.share >= 0.4) out.push({ ...base, passed: false, why: 'Several groups share the change, so no single one drives it.' });
    } else if (lift < 0.2) out.push({ ...base, passed: false, why: 'The biggest group moved the most, but only in line with its size.' });
    else {
      // The same answer has to come from the odd periods alone and the even ones alone.
      const halves = [0, 1].every((parity) => {
        const pick = (i: number) => i % 2 === parity;
        const d = ends(total, pick).d;
        return ends(series[top.g]!, pick).d / d >= 0.5 && Math.sign(d) === sign;
      });
      const clear = Math.abs(top.m.d) > 3 * top.m.se;
      const passed = clear && (halves || w < 4);
      out.push({ ...base, passed, why: passed ? 'One group makes most of the change, far beyond its share of the total, and every other period says the same.' : 'One group seems to drive the change, but its own ups and downs are nearly as big.' });
    }
  } else if (series.length >= 2) {
    const order = moves.map((m, g) => ({ g, m, part: m.d / whole.a })).sort((a, b) => b.part - a.part);
    const [riser, faller] = [order[0]!, order[order.length - 1]!];
    const effect = Math.min(riser.part, -faller.part);
    if (effect >= 0.06) {
      const passed = effect >= 0.1 && riser.m.d > 3 * riser.m.se && -faller.m.d > 3 * faller.m.se;
      out.push({
        kind: 'offset',
        split,
        riser: riser.g,
        faller: faller.g,
        window: w,
        passed,
        score: 0.95 * sized(effect, 0.12),
        why: passed ? 'The total barely moves, while one group rises and another falls by about as much, well beyond their usual ups and downs.' : 'Two groups move in opposite directions, but not by enough.',
      });
    }
  }
  return out;
}

const smooth = (s: number[]) => s.map((_, i) => mean(s.slice(Math.max(0, i - 1), i + 2)));

function findCrossover(model: Model, split: number, seasonal: boolean): Finding | undefined {
  const series = groupSeries(model, split).map((s) => {
    let last = real(s)[0] ?? 0;
    return s.map((v) => (last = v ?? last));
  });
  const n = series[0]?.length ?? 0;
  if (n < 8) return undefined;
  const w = windowOf(model, seasonal);
  const first = series.map((s) => mean(s.slice(0, w)));
  const final = series.map((s) => mean(s.slice(n - w)));
  const led = first.indexOf(Math.max(...first));
  const leads = final.indexOf(Math.max(...final));
  const total = mean(real(seriesOf(model)).map(Math.abs)) || 1;
  let best: Extract<Finding, { kind: 'crossover' }> | undefined;
  for (let a = 0; a < Math.min(6, series.length); a++) {
    for (let b = 0; b < Math.min(6, series.length); b++) {
      if (a === b || first[a]! >= first[b]! || final[a]! <= final[b]!) continue;
      const pair = (Math.abs(first[a]!) + Math.abs(first[b]!) + Math.abs(final[a]!) + Math.abs(final[b]!)) / 4 || 1;
      const [before, after] = [(first[b]! - first[a]!) / pair, (final[a]! - final[b]!) / pair];
      const gap = series[a]!.map((v, i) => v - series[b]![i]!);
      const eased = smooth(gap);
      let at = n;
      while (at > 0 && eased[at - 1]! > 0) at--;
      while (at < n && gap[at]! <= 0) at++;
      while (at > 0 && at < n && gap[at - 1]! > 0) at--;
      const held = gap.map((v, i) => (i >= at && v > 0 ? i : -1)).filter((i) => i >= 0);
      const isLead = led === b && leads === a;
      const [gapFirst, gapLast] = [gap.slice(0, w), gap.slice(n - w)];
      const clear = Math.abs(mean(gapFirst)) > 2.5 * spread(gapFirst, [0]) && Math.abs(mean(gapLast)) > 2.5 * spread(gapLast, [0]);
      const enough = before >= 0.1 && after >= 0.1 && n - at >= 3 && held.length >= (n - at) * 0.8;
      // Small groups trading places near the bottom is not a story.
      const weightOf = model.agg === 'mean' ? 1 : Math.min(1, (pair * 2) / total / 0.35);
      const passed = clear && enough && isLead && weightOf > 0.5;
      // Trading places takes two. When only one of them moved, the story is that one (see findDriver).
      const both = model.agg === 'mean' || (final[b]! < 0.93 * first[b]! && final[a]! > 1.07 * first[a]!);
      const score = (isLead ? (both ? 1.05 : 0.9) : 0.5) * sized(before + after, 0.4) * weightOf;
      const why = passed
        ? 'The early leader is passed, the gap is wide at both ends, and the new leader stays ahead.'
        : !isLead
          ? 'Two groups trade places, but not at the top.'
          : 'Two groups trade places at the top, but the gap is too small or keeps swapping.';
      if (!best || Number(passed) > Number(best.passed) || (passed === best.passed && score > best.score)) best = { kind: 'crossover', split, riser: a, leader: b, at, held, led: isLead, both, window: w, passed, score, why };
    }
  }
  return best;
}

function findDominant(model: Model, split: number): Finding | undefined {
  const { of, names } = model.splits[split]!;
  const sums = names.map(() => 0);
  const top = names.map(() => 0);
  const halves = [names.map(() => 0), names.map(() => 0)];
  // Halves drawn by dice: every other row would line up with files that alternate.
  const roll = dice(3);
  for (let r = 0; r < of.length; r++) {
    const side = roll() < 0.5 ? 0 : 1;
    const g = of[r]!;
    if (g < 0) continue;
    const v = model.value[r]!;
    if (v < 0 && model.agg === 'sum') return undefined;
    sums[g]! += v;
    top[g] = Math.max(top[g]!, v);
    halves[side]![g]! += v;
  }
  const total = sums.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return undefined;
  const group = sums.indexOf(Math.max(...sums));
  const next = Math.max(...sums.filter((_, g) => g !== group));
  const share = sums[group]! / total;
  const bar = names.length === 2 ? 0.72 : 0.42;
  const big = share >= bar && sums[group]! >= 2 * next;
  if (share < Math.max(bar - 0.12, 1.6 / names.length)) return undefined;
  const base = { kind: 'dominant' as const, split, group, score: 0.72 * sized(share - next / total, 0.2) };
  if (!big) return { ...base, passed: false, why: 'The biggest group is not far enough ahead of the next one.' };
  const without = sums[group]! - top[group]!;
  const holds = without >= 1.6 * next && halves.every((h) => h[group]! === Math.max(...h));
  return { ...base, passed: holds, why: holds ? 'It stays far ahead without its biggest row, and in both halves of a random split.' : 'Its lead rests on one big row.' };
}

function findGap(model: Model, split: number): Finding | undefined {
  const { of, names } = model.splits[split]!;
  const by = names.map(() => [] as number[]);
  const every: number[] = [];
  for (let r = 0; r < of.length; r++) {
    if (of[r]! < 0) continue;
    by[of[r]!]!.push(model.value[r]!);
    every.push(model.value[r]!);
  }
  const scale = Math.abs(mean(every)) || 1;
  const gaps = by.map((own, g) => {
    const rest = by.flatMap((xs, h) => (h === g ? [] : xs));
    const d = mean(own) - mean(rest);
    return { g, d, t: Math.abs(d) / (spread(own, rest) || 1e-9), n: own.length, mid: median(own) - median(rest) };
  });
  const usable = gaps.filter((x) => x.n >= 5);
  if (usable.length < 2) return undefined;
  const order = [...usable].sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const top = order[0]!;
  const effect = Math.abs(top.d) / scale;
  if (effect < 0.05) return undefined;
  // With two groups the higher one is named; "the rest" is the other.
  const group = usable.length === 2 ? order.find((x) => x.d > 0)!.g : top.g;
  const base = { kind: 'gap' as const, split, group, up: usable.length === 2 ? true : top.d > 0, score: 0.8 * sized(effect, 0.18) };
  if (effect < 0.1 || top.t < 5) return { ...base, passed: false, why: 'The groups differ, but not by more than their own rows do.' };
  if (usable.length > 2 && Math.abs(order[1]!.d) > 0.7 * Math.abs(top.d) && order[1]!.d * top.d > 0) return { ...base, passed: false, why: 'Two groups stand apart about equally, so there is no single one to name.' };
  const holds = Math.sign(top.mid) === Math.sign(top.d) && Math.abs(top.mid) > 0.4 * Math.abs(top.d);
  return { ...base, passed: holds, why: holds ? 'The middle values say the same as the averages, so it is not a few extreme rows.' : 'The gap comes from a few extreme rows; the middle values hardly differ.' };
}
