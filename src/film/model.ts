/**
 * From a grid of cells to something a story can be looked for in: which column
 * is time, which number matters, which columns split it up, and which rows to
 * leave out. Every row left out and every guess made is written down in `notes`.
 */
import type { Grain } from './types';
import {
  cleanLabel,
  currencyOf,
  guessDateOrder,
  isMissing,
  nextPeriod,
  parseDate,
  parseNumber,
  periodName,
  periodShort,
  periodStart,
  prettyName,
  fromDay,
  toDay,
  usesDecimalComma,
  type DateForm,
  type DateOrder,
} from './values';

export type Grid = string[][];

/** sum: adds up (sales). mean: only makes sense averaged (price, rating). count: no number, so count rows. */
export type Agg = 'sum' | 'mean' | 'count';

export interface Time {
  name: string;
  grain: Grain;
  /** Full periods only, in order, with no holes; a period may have no rows. */
  starts: number[];
  labels: string[];
  short: string[];
  noYear: boolean;
}

export interface Split {
  name: string;
  /** Biggest first. */
  names: string[];
  /** Per row; -1 when blank. */
  of: Int32Array;
}

export interface Model {
  grid: Grid;
  header: string[];
  /** Zero-based line of the grid behind each row; add 1 for the row number in the file. */
  line: Int32Array;
  /** The measure per row. */
  value: Float64Array;
  agg: Agg;
  unit: string;
  measure: { name: string; column: number };
  measures: { name: string; column: number }[];
  time?: Time;
  /** Period per row, or -1. All zero without time. */
  period: Int32Array;
  /** Day number per row, when each row has a real date. */
  day?: Int32Array;
  splits: Split[];
  /** Per period, how many rows had no readable measure and were left out. */
  blanks?: number[];
  notes: string[];
  /** "rows", or "values" when a wide file was turned on its side. */
  noun: 'row' | 'value';
}

export type ModelProblem = { problem: 'no-table' | 'too-few-rows' };

const MEAN_WORDS = /\b(?:rate|ratio|percent|percentage|pct|price|avg|average|mean|median|score|rating|temperature|temp|age|margin|index|speed|level|humidity|balance|stock|population|headcount|per|share|utilisation|utilization|occupancy|latency|duration|wait)\b|%/i;
const MEASURE_WORDS: [RegExp, number][] = [
  [/\b(?:revenue|sales|turnover|amount|takings)\b/i, 6],
  [/\b(?:total|value|spend|spent|cost|income|profit|expense|expenses)\b/i, 5],
  [/\b(?:quantity|qty|units|count|visits|visitors|orders|users|sold|tickets|calls|trips|kwh|litres|hours)\b/i, 4],
];
const DULL_WORDS = /\b(?:target|budget|forecast|discount|tax|vat|plan|previous|last year)\b/i;
const NOT_MEASURE = /\b(?:lat|latitude|lon|lng|long|longitude|year|month|day|week|quarter|hour|weekday)\b/i;
const ID_LAST = /(?:^|[\s_\-.#])(?:id|no|nr|number|code|ref|reference|sku|zip|zipcode|postcode|phone|mobile|tel|account|barcode|ean|isbn|key|uuid|index|#)\.?$|id$/i;
const TIME_WORDS = /\b(?:date|month|year|week|weekday|day|quarter|time|period)\b/i;

const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ');
const isTotalWord = (cell: string) =>
  /^(?:(?:grand|sub|sum|overall)[\s-]?)?totals?\s*:?$|^sum\s*:?$|^(?:grand|sub)[\s-]?totals?\b|^totals? (?:for|of|\d{4})\b/i.test(cell.trim());
const maybeTotalWord = (cell: string) => /^(?:all|total|overall|sum|combined|whole)\b/i.test(cell.trim());

interface Column {
  i: number;
  raw: string;
  name: string;
  kind: 'date' | 'number' | 'id' | 'text' | 'empty';
  fill: number;
  distinct: number;
}

function sample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  // The start is kept whole, so dates in file order still read in order.
  const step = (items.length - max / 2) / (max / 2);
  return [...items.slice(0, max / 2), ...Array.from({ length: max / 2 }, (_, k) => items[Math.floor(max / 2 + k * step)]!)];
}

/** The line that names the columns: the first one about as wide as the table and made of words. */
function findHeader(grid: Grid): { at: number; made: boolean } {
  const width = (row: string[]) => row.reduce((n, cell) => n + (cell.trim() === '' ? 0 : 1), 0);
  const widths = grid.slice(0, 200).map(width).filter((w) => w > 0).sort((a, b) => a - b);
  const typical = widths[widths.length >> 1] ?? 0;
  for (let at = 0; at < Math.min(grid.length, 20); at++) {
    const cells = grid[at]!.filter((cell) => cell.trim() !== '');
    if (cells.length < Math.max(1, typical * 0.6)) continue;
    const dataLike = cells.filter((cell) => parseNumber(cell) !== undefined && !/^(?:19|20)\d\d$/.test(cell.trim()) || parseDate(cell)?.form === 'day').length;
    return { at, made: dataLike > cells.length / 2 };
  }
  return { at: 0, made: false };
}

const letter = (i: number): string => (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** Numbers that name things rather than measure them. */
function looksLikeId(name: string, cells: string[]): boolean {
  const spaced = words(name).trim();
  if (/^(?:number|no|nr) of\b/i.test(spaced)) return false;
  if (ID_LAST.test(name.trim()) || ID_LAST.test(spaced)) return true;
  const digits = cells.map((cell) => cell.trim());
  if (digits.some((cell) => !/^\d+$/.test(cell))) return false;
  if (digits.filter((cell) => cell.length > 1 && cell[0] === '0').length > digits.length * 0.05) return true;
  if (digits.length < 8 || new Set(digits).size < digits.length * 0.95) return false;
  if (digits.every((cell) => cell.length === digits[0]!.length && cell.length >= 8)) return true;
  // 1001, 1002, 1003: counted off one by one.
  const sorted = digits.map(Number).sort((a, b) => a - b);
  let ones = 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i]! - sorted[i - 1]! === 1) ones++;
  return ones >= (sorted.length - 1) * 0.8;
}

function profile(grid: Grid, first: number, header: string[]): Column[] {
  const rows = sample(grid.slice(first), 4000);
  return header.map((raw, i) => {
    const all = rows.map((row) => row[i] ?? '');
    const cells = all.filter((cell) => !isMissing(cell));
    const base = { i, raw, name: prettyName(raw), fill: cells.length / Math.max(1, all.length), distinct: new Set(cells).size };
    if (cells.length === 0) return { ...base, kind: 'empty' as const };
    const dates = cells.map((cell) => parseDate(cell));
    const dated = dates.filter(Boolean).length / cells.length;
    // 2023 is a year in a column called Year, and a plain number in one called Sales.
    const onlyYears = dates.every((d) => !d || d.form === 'year');
    if (dated >= 0.7 && (!onlyYears || /\b(?:year|yr|fy|season|period|date)\b/i.test(words(raw)))) return { ...base, kind: 'date' as const };
    const comma = usesDecimalComma(cells);
    const numbers = cells.filter((cell) => parseNumber(cell, comma)).length / cells.length;
    if (numbers >= 0.8) return { ...base, kind: looksLikeId(raw, cells) ? ('id' as const) : ('number' as const) };
    return { ...base, kind: 'text' as const };
  });
}

/** A file with a column per month: one row per value instead. */
function unpivot(grid: Grid, at: number, header: string[], columns: Column[]) {
  const wide = columns.filter((c) => {
    const date = parseDate(c.raw);
    return date !== undefined && (c.kind === 'number' || c.kind === 'id' || c.kind === 'empty');
  });
  if (wide.length < 4 || columns.some((c) => c.kind === 'date' && !wide.includes(c))) return undefined;
  const numeric = columns.filter((c) => c.kind === 'number');
  if (wide.length < numeric.length * 0.6) return undefined;
  const keep = columns.filter((c) => !wide.includes(c) && c.kind === 'text');
  const out: Grid = [[...keep.map((c) => c.raw), 'Period', 'Value']];
  const line = [at];
  const bottom = bottomTotal(grid, at, keep, wide);
  for (let r = at + 1; r < grid.length; r++) {
    const row = r === bottom ? grid[r]!.map((cell, i) => (i === keep[0]!.i ? 'Total' : cell)) : grid[r]!;
    for (const c of wide) {
      if (isMissing(row[c.i])) continue;
      out.push([...keep.map((k) => row[k.i] ?? ''), header[c.i]!, row[c.i]!]);
      line.push(r);
    }
  }
  return { grid: out, line };
}

/** A last line with no names that holds the sum of each column above it. */
function bottomTotal(grid: Grid, at: number, keep: Column[], wide: Column[]): number | undefined {
  let last = grid.length - 1;
  while (last > at && grid[last]!.every((cell) => cell.trim() === '')) last--;
  if (keep.length === 0 || last < at + 3 || !keep.every((k) => isMissing(grid[last]![k.i]))) return undefined;
  const sums = wide.map((c) => {
    const cells = grid.slice(at + 1, last + 1).map((row) => row[c.i] ?? '');
    const comma = usesDecimalComma(cells);
    const values = cells.map((cell) => parseNumber(cell, comma)?.value ?? 0);
    return close(values.pop()!, values.reduce((a, b) => a + b, 0));
  });
  return sums.filter(Boolean).length >= wide.length * 0.9 ? last : undefined;
}

const plural = (n: number, word: string) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
const quantile = (sorted: ArrayLike<number>, q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))]!;
const RANK: Record<DateForm, number> = { 'month-only': 2, day: 0, month: 2, quarter: 3, year: 4 };
const GRAINS: Grain[] = ['day', 'week', 'month', 'quarter', 'year'];
const GRAIN_WORD: Record<Grain, string> = { day: 'day', week: 'week', month: 'month', quarter: 'quarter', year: 'year' };

export function buildModel(input: Grid, wantedMeasure?: number): Model | ModelProblem {
  const notes: string[] = [];
  const found = findHeader(input);
  const widest = input.slice(0, 500).reduce((max, row) => Math.max(max, row.length), 0);
  if (widest === 0) return { problem: 'no-table' };
  let header = Array.from({ length: widest }, (_, i) => (found.made ? '' : (input[found.at]?.[i] ?? ''))).map((name, i) => (name.trim() === '' ? `Column ${letter(i)}` : name));
  let first = found.made ? found.at : found.at + 1;
  if (found.made) notes.push('The first row looks like data, not names, so the columns are called A, B, C.');
  else if (found.at > 0) notes.push(`The column names are on row ${found.at + 1}; the ${found.at === 1 ? 'row' : 'rows'} above are not part of the table.`);

  let grid = input;
  let lineOf: (r: number) => number = (r) => r;
  let columns = profile(grid, first, header);
  let noun: Model['noun'] = 'row';
  const flipped = unpivot(grid, found.at, header, columns);
  if (flipped) {
    grid = flipped.grid;
    header = grid[0]!;
    first = 1;
    lineOf = (r) => flipped.line[r]!;
    columns = profile(grid, 1, header);
    noun = 'value';
    notes.push('The file has a column for each period, so it was read as one value per cell.');
  }

  // ── Rows that aren't data: blank lines, repeated headers ──────────────────
  let rows: number[] = [];
  let repeated = 0;
  const headerKey = JSON.stringify(header.map((cell) => cell.trim()));
  for (let r = first; r < grid.length; r++) {
    const row = grid[r]!;
    if (row.every((cell) => cell.trim() === '')) continue;
    if (row.length === header.length && JSON.stringify(row.map((cell) => cell.trim())) === headerKey) {
      repeated++;
      continue;
    }
    rows.push(r);
  }
  if (repeated) notes.push(`${plural(repeated, 'row')} repeated the column names and ${repeated === 1 ? 'was' : 'were'} left out.`);
  if (rows.length < 8) return { problem: 'too-few-rows' };
  const cell = (r: number, c: number) => grid[r]![c] ?? '';

  // ── Totals already in the file ────────────────────────────────────────────
  const totals = labelledTotals(rows, grid, columns);
  for (const { column, own } of namedTotal(rows, grid, columns, totals)) {
    for (const r of own) totals.delete(r);
    notes.push(`“Total” under ${column.name} isn't the others added up, so it was kept as a name like any other.`);
  }
  rows = rows.filter((r) => !totals.has(r));

  // ── The measure ───────────────────────────────────────────────────────────
  const numeric = columns.filter((c) => c.kind === 'number' && c.fill >= 0.3 && c.distinct > 1 && !NOT_MEASURE.test(words(c.raw)));
  const isMean = (c: Column) => MEAN_WORDS.test(words(c.raw));
  const appeal = (c: Column) => {
    let score = 2 + c.fill;
    for (const [pattern, points] of MEASURE_WORDS) if (pattern.test(words(c.raw))) score = Math.max(score, points + c.fill);
    if (isMean(c)) score -= 2;
    if (DULL_WORDS.test(words(c.raw))) score -= 3;
    return score;
  };
  const ranked = [...numeric].sort((a, b) => appeal(b) - appeal(a) || a.i - b.i);
  const chosen = ranked.find((c) => c.i === wantedMeasure) ?? ranked[0];
  const measures = ranked.slice(0, 12).map((c) => ({ name: c.name, column: c.i }));

  let value = new Float64Array(grid.length).fill(NaN);
  let agg: Agg = 'count';
  let valueless: number[] = [];
  let dateOrder: DateOrder = 'dmy';
  let unit = '';
  if (chosen) {
    const cells = rows.map((r) => cell(r, chosen.i));
    const comma = usesDecimalComma(sample(cells, 4000));
    const units = new Map<string, number>();
    const unitOf = new Map<number, string>();
    let unreadable = 0;
    let blank = 0;
    for (const r of rows) {
      const raw = cell(r, chosen.i);
      if (isMissing(raw)) {
        blank++;
        continue;
      }
      const parsed = parseNumber(raw, comma);
      if (!parsed) {
        unreadable++;
        continue;
      }
      value[r] = parsed.value;
      unitOf.set(r, parsed.unit);
      units.set(parsed.unit, (units.get(parsed.unit) ?? 0) + 1);
    }
    // Money in two currencies can't be added up. A currency can sit in the cell
    // or in a column of its own.
    const named = (c: Column) => c.distinct <= 40 && /\b(?:currency|currencies|ccy|curr)\b/i.test(words(c.raw));
    const codes = columns.find((c) => c.kind === 'text' && named(c)) ?? columns.find((c) => c.kind === 'text' && c.distinct <= 12 && rows.slice(0, 50).every((r) => isMissing(cell(r, c.i)) || currencyOf(cell(r, c.i)) !== undefined));
    if (codes) {
      units.clear();
      for (const r of rows) {
        const raw = cell(r, codes.i);
        if (isMissing(raw) || Number.isNaN(value[r]!)) continue;
        // A code this page doesn't know is still another currency.
        const code = currencyOf(raw) ?? cleanLabel(raw, 12).toUpperCase();
        unitOf.set(r, code);
        units.set(code, (units.get(code) ?? 0) + 1);
      }
    }
    // One "12%" among plain amounts is a slip, and can't be added to them.
    const percents = units.get('%') ?? 0;
    if (percents && percents * 2 < [...units.values()].reduce((a, b) => a + b, 0)) {
      for (const r of rows) if (unitOf.get(r) === '%') value[r] = NaN;
      units.delete('%');
      notes.push(`${plural(percents, noun)} with a percentage under ${chosen.name} ${percents === 1 ? 'was' : 'were'} left out, as most of the column isn't percentages.`);
    }
    const byUse = [...units].filter(([u]) => u !== '').sort((a, b) => b[1] - a[1]);
    if (byUse.length > 0) {
      unit = byUse[0]![0];
      let foreign = 0;
      for (const r of rows) {
        const u = unitOf.get(r) ?? '';
        if (u === '' || u === unit || Number.isNaN(value[r]!)) continue;
        value[r] = NaN;
        foreign++;
      }
      if (foreign) notes.push(`${plural(foreign, 'row')} in other currencies (${byUse.slice(1).map(([u]) => u).join(', ')}) ${foreign === 1 ? 'was' : 'were'} left out, as they can't be added to ${unit}.`);
    }
    if (!unit) {
      const inName = /[([]\s*([A-Za-z]{3}|[$€£¥R])\s*[)\]]|\b(ZAR|USD|EUR|GBP|MZN)\b/.exec(chosen.raw);
      const code = inName?.[1] ?? inName?.[2];
      if (code) unit = currencyOf(code) ?? (code.length === 1 ? code : '');
    }
    agg = isMean(chosen) || unit === '%' ? 'mean' : 'sum';
    if (blank) notes.push(`${plural(blank, noun)} with no ${chosen.name} ${blank === 1 ? 'was' : 'were'} left out, not counted as zero.`);
    if (unreadable) notes.push(`${plural(unreadable, noun)} had something other than a number under ${chosen.name} and ${unreadable === 1 ? 'was' : 'were'} left out.`);
    valueless = rows.filter((r) => Number.isNaN(value[r]!));
    rows = rows.filter((r) => !Number.isNaN(value[r]!));
  } else {
    value = new Float64Array(grid.length).fill(1);
    notes.push('There is no number to add up, so the film counts rows.');
  }
  if (agg === 'sum') {
    const last = lastLineTotal(rows, grid, columns, value);
    if (last !== undefined) {
      totals.add(last);
      rows.pop();
    }
  }
  if (rows.length < 8) return { problem: 'too-few-rows' };

  // ── Time ──────────────────────────────────────────────────────────────────
  const timeColumns = columns.filter((c) => c.kind === 'date' && c.fill >= 0.5);
  const timeScore = (c: Column) => {
    const cells = rows.slice(0, 40).map((r) => cell(r, c.i));
    const forms = cells.map((x) => parseDate(x)?.form);
    // Beside a Month column, a Year column only fills in the year.
    const day = forms.includes('day') ? 2 : forms.every((f) => !f || f === 'year') ? -1 : 0;
    return day + c.fill + (/\bdate\b/i.test(words(c.raw)) ? 1 : 0) - (/\b(?:birth|dob|due|updated|expiry|end)\b/i.test(words(c.raw)) ? 3 : 0);
  };
  const timeColumn = [...timeColumns].sort((a, b) => timeScore(b) - timeScore(a) || a.i - b.i)[0];
  const dayOf = new Int32Array(grid.length).fill(NO_DAY);
  let time: Time | undefined;
  let form: DateForm = 'day';
  let period = new Int32Array(grid.length).fill(-1);
  let partial: { label: string; why: string }[] = [];

  if (timeColumn) {
    const cells = rows.map((r) => cell(r, timeColumn.i)).filter((x) => !isMissing(x));
    const { order, basis } = guessDateOrder(sample(cells, 4000));
    dateOrder = order;
    // "Mar" beside a Year column is a real month.
    const yearColumn = columns.find((c) => c.i !== timeColumn.i && /^(?:year|yr|fy)$/i.test(words(c.raw).trim()));
    const forms = new Map<DateForm, number>();
    let undated = 0;
    for (const r of rows) {
      const parsed = parseDate(cell(r, timeColumn.i), order);
      if (!parsed) {
        undated++;
        continue;
      }
      let { day } = parsed;
      let kind = parsed.form;
      const year = yearColumn && kind === 'month-only' ? Number(cell(r, yearColumn.i)) : NaN;
      if (year > 1800 && year < 2300) {
        day = toDay(year, fromDay(day).getUTCMonth(), 1);
        kind = 'month';
      }
      dayOf[r] = day;
      forms.set(kind, (forms.get(kind) ?? 0) + 1);
    }
    const dated = rows.filter((r) => dayOf[r] !== NO_DAY);
    if (forms.size === 1 && forms.has('month-only')) {
      const start = yearStart(dated.map((r) => fromDay(dayOf[r]!).getUTCMonth()));
      if (start) for (const r of dated) if (fromDay(dayOf[r]!).getUTCMonth() < start) dayOf[r] = toDay(2002, fromDay(dayOf[r]!).getUTCMonth(), 1);
    }
    // A year typed as 2204 would stretch the film over two centuries.
    const sorted = Int32Array.from(dated.map((r) => dayOf[r]!)).sort();
    let stray = 0;
    if (sorted.length >= 20) {
      const [lo, hi] = [quantile(sorted, 0.02), quantile(sorted, 0.98)];
      const reach = Math.max(60, (hi - lo) * 0.75);
      for (const r of dated) {
        if (dayOf[r]! < lo - reach || dayOf[r]! > hi + reach) {
          dayOf[r] = NO_DAY;
          stray++;
        }
      }
    }
    form = [...forms].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'day';
    const coarse = [...forms].filter(([, n]) => n >= dated.length * 0.02).reduce((max, [f]) => Math.max(max, RANK[f]), 0);
    const usable = rows.filter((r) => dayOf[r] !== NO_DAY);
    const grain = pickGrain(usable.map((r) => dayOf[r]!), GRAINS[coarse]!);
    if (grain && usable.length >= rows.length * 0.5) {
      if (basis === 'mixed') notes.push(`Some dates under ${timeColumn.name} put the day first and some the month first. Dates that could be either were read as ${order === 'dmy' ? 'day first' : 'month first'}, like most of the clear ones.`);
      else if (basis === 'guess') notes.push(`Dates such as 03/04 under ${timeColumn.name} were read as day first. Nothing in the file settles it.`);
      else if (basis === 'sequence') notes.push(`Dates such as 03/04 were read as ${order === 'dmy' ? 'day first' : 'month first'}, as that puts the rows in order.`);
      if (undated) notes.push(`${plural(undated, noun)} with no readable date ${undated === 1 ? 'was' : 'were'} left out.`);
      if (stray) notes.push(`${plural(stray, noun)} dated far away from all the others ${stray === 1 ? 'was' : 'were'} left out as likely typing mistakes.`);
      rows = usable;
      const result = periods(rows, dayOf, grain, form === 'month-only');
      time = { name: timeColumn.name, grain, noYear: form === 'month-only', ...result };
      period = result.period;
    }
  }

  // ── Columns to split by ───────────────────────────────────────────────────
  const splitColumns = columns.filter(
    (c) => c.kind === 'text' && c.i !== timeColumn?.i && !TIME_WORDS.test(words(c.raw)) && !isTimeText(rows.slice(0, 60).map((r) => cell(r, c.i))),
  );
  let splits: Split[] = [];
  let merged = 0;
  for (const c of splitColumns) {
    const split = buildSplit(rows, grid, c);
    if (!split) continue;
    merged += split.merged;
    splits.push(split);
  }
  if (merged) notes.push(`${plural(merged, 'name')} differed only in capitals or spaces and ${merged === 1 ? 'was' : 'were'} joined up.`);

  // "All regions" beside each region: a group that is the others added up.
  const summed = agg === 'sum' ? groupTotals(rows, value, period, splits) : new Set<number>();
  for (const r of summed) totals.add(r);
  if (totals.size) {
    notes.push(`${plural(totals.size, noun)} already ${totals.size === 1 ? 'holds a total' : 'hold totals'} and ${totals.size === 1 ? 'was' : 'were'} left out, so nothing is counted twice.`);
  }
  if (summed.size) {
    rows = rows.filter((r) => !summed.has(r));
    splits = splitColumns.map((c) => buildSplit(rows, grid, c)).filter((s) => s !== undefined);
    if (time) {
      const result = periods(rows, dayOf, time.grain, time.noYear);
      time = { ...time, ...result };
      period = result.period;
    }
  }

  // ── A first or last period that stops part-way ────────────────────────────
  if (time) {
    partial = findPartial(rows, dayOf, time, period, form, agg === 'count');
    for (const { label, why } of partial) {
      notes.push(`${cleanLabel(label, 40).replace(/^the/, 'The')} ${why}, so it is left out.${agg === 'mean' ? '' : ` Shown as it is, it would look like a false ${label === time.labels[0] ? 'climb after it' : 'drop'}.`}`);
    }
    if (partial.length) {
      const drop = new Set(partial.map(({ label }) => time!.labels.indexOf(label)));
      rows = rows.filter((r) => !drop.has(period[r]!));
      const result = periods(rows, dayOf, time.grain, time.noYear);
      time = { ...time, ...result };
      period = result.period;
    }
    const empty = time.starts.length - new Set(rows.map((r) => period[r]!)).size;
    if (empty) notes.push(`${plural(empty, GRAIN_WORD[time.grain])} in between ${empty === 1 ? 'has' : 'have'} no rows. The line skips ${empty === 1 ? 'it' : 'them'} and does not count ${empty === 1 ? 'it' : 'them'} as zero.`);
  }
  if (rows.length < 8) return { problem: 'too-few-rows' };
  let blanks: number[] | undefined;
  if (time && valueless.length) {
    const index = new Map(time.starts.map((s, i) => [s, i]));
    blanks = time.starts.map(() => 0);
    for (const r of valueless) {
      const day = parseDate(cell(r, timeColumn!.i), dateOrder)?.day;
      const at = day === undefined ? undefined : index.get(periodStart(day, time.grain));
      if (at !== undefined) blanks[at]!++;
    }
  }

  const seen = new Set<string>();
  let copies = 0;
  if (rows.length <= 200_000) {
    const inPeriod = new Map<number, number>();
    for (const r of rows) {
      const key = grid[r]!.join('\u0001');
      if (seen.has(key)) {
        copies++;
        inPeriod.set(period[r]!, (inPeriod.get(period[r]!) ?? 0) + 1);
      } else seen.add(key);
    }
    // Without an ID, two rows may well be the same by chance, but not half a period and hardly any elsewhere.
    const [worst, most] = [...inPeriod].reduce((m, x) => (x[1] > m[1] ? x : m), [-1, 0]);
    const pasted = time !== undefined && worst >= 0 && most >= 3 && most >= copies * 0.8 && most >= rows.filter((r) => period[r] === worst).length * 0.3;
    if (copies && noun === 'row' && (pasted || columns.some((c) => c.kind === 'id'))) notes.push(`${plural(copies, 'row')} ${copies === 1 ? 'is an exact copy' : 'are exact copies'} of another row${pasted ? `, nearly all of them in ${time!.labels[worst]}` : ''}. ${copies === 1 ? 'It was' : 'They were'} kept; check whether ${copies === 1 ? 'it belongs' : 'they belong'}.`);
  }

  // Keep only the rows used, closing the gaps.
  const n = rows.length;
  const at = Int32Array.from(rows);
  const pick = (from: Int32Array) => at.map((r) => from[r]!);
  const model: Model = {
    grid,
    header,
    line: at.map((r) => lineOf(r)),
    value: Float64Array.from(rows, (r) => value[r]!),
    agg,
    unit,
    measure: chosen ? { name: flipped && chosen.raw === 'Value' ? 'value' : chosen.name, column: chosen.i } : { name: 'rows', column: -1 },
    measures: flipped ? [] : measures,
    ...(time && { time }),
    period: time ? pick(period) : new Int32Array(n),
    ...(time && form === 'day' && { day: pick(dayOf) }),
    ...(blanks && { blanks }),
    splits: splits.map((s) => ({ name: s.name, names: s.names, of: pick(s.of) })),
    notes,
    noun,
  };
  for (const split of model.splits) orderSplit(model, split);
  model.splits = model.splits.filter((s) => s.names.length >= 2);
  rowOf.set(model, at);
  return model;
}

/** The grid row behind each model row, for showing the cells themselves. */
const rowOf = new WeakMap<Model, Int32Array>();
export const cellsOf = (model: Model, row: number): string[] => model.grid[rowOf.get(model)![row]!]!;

const NO_DAY = -2_147_483_648;

const isTimeText = (cells: string[]) => {
  const real = cells.filter((c) => !isMissing(c));
  return real.length > 0 && real.every((c) => parseDate(c) !== undefined || /^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?$/i.test(c.trim()));
};

/** The month a year without a number starts in, when the file runs past December: July to June starts in July. */
function yearStart(months: number[]): number {
  const seen = [...new Set(months)];
  const follows = (list: number[]) => list.every((m, i) => i === 0 || m === (list[i - 1]! + 1) % 12);
  const order = follows(seen) ? seen : seen.reverse();
  return follows(order) ? order[0]! : 0;
}

/** The finest grain that gives between 6 and 72 periods with few holes. */
function pickGrain(days: number[], finest: Grain): Grain | undefined {
  const from = GRAINS.indexOf(finest);
  const options = GRAINS.slice(from).map((grain) => {
    const set = new Set(days.map((d) => periodStart(d, grain)));
    const starts = [...set].sort((a, b) => a - b);
    let span = 0;
    for (let s = starts[0]!, end = starts[starts.length - 1]!; s !== undefined && s <= end && span < 5000; s = nextPeriod(s, grain)) span++;
    return { grain, span, fill: set.size / Math.max(1, span) };
  });
  const fits = options.filter(({ span, fill }) => span >= 6 && span <= 72 && fill >= 0.6);
  // Months read best, but only when there are enough of them to show a shape:
  // a week that went wrong disappears inside a month.
  const enough = (g: Grain, least: number) => fits.find(({ grain, span }) => grain === g && span >= least)?.grain;
  return enough('month', 14) ?? enough('week', 12) ?? fits[0]?.grain;
}

function periods(rows: number[], dayOf: Int32Array, grain: Grain, noYear: boolean) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) {
    const s = periodStart(dayOf[r]!, grain);
    if (s < lo) lo = s;
    if (s > hi) hi = s;
  }
  const starts: number[] = [];
  for (let s = lo; s <= hi; s = nextPeriod(s, grain)) starts.push(s);
  const index = new Map(starts.map((s, i) => [s, i]));
  const period = new Int32Array(dayOf.length).fill(-1);
  for (const r of rows) period[r] = index.get(periodStart(dayOf[r]!, grain))!;
  return { starts, period, labels: starts.map((s) => periodName(s, grain, noYear)), short: starts.map((s) => periodShort(s, grain, noYear)) };
}

/** The first and last periods, when the file only covers part of them. */
function findPartial(rows: number[], dayOf: Int32Array, time: Time, period: Int32Array, form: DateForm, counting: boolean) {
  const n = time.starts.length;
  if (n < 5) return [];
  const count = new Array<number>(n).fill(0);
  const firstDay = new Array<number>(n).fill(Infinity);
  const lastDay = new Array<number>(n).fill(-Infinity);
  for (const r of rows) {
    const p = period[r]!;
    count[p]!++;
    const start = time.starts[p]!;
    const length = nextPeriod(start, time.grain) - start;
    firstDay[p] = Math.min(firstDay[p]!, (dayOf[r]! - start) / length);
    lastDay[p] = Math.max(lastDay[p]!, (dayOf[r]! - start + 1) / length);
  }
  const middle = count.map((_, i) => i).filter((i) => i > 0 && i < n - 1 && count[i]! > 0);
  if (middle.length < 3) return [];
  const out: { label: string; why: string }[] = [];
  const counts = middle.map((i) => count[i]!).sort((a, b) => a - b);
  const steady = counts[0]! >= counts[counts.length >> 1]! * 0.85;
  // When rows are the measure, fewer of them is news, not a gap.
  const thin = (i: number) => !counting && steady && counts[counts.length >> 1]! >= 3 && count[i]! <= counts[counts.length >> 1]! * 0.7;
  const usual = middle.map((i) => lastDay[i]!).sort((a, b) => a - b);
  const early = middle.map((i) => firstDay[i]!).sort((a, b) => a - b);
  const byDay = form === 'day' && time.grain !== 'day';
  // One in twenty may be oddly short; below all the rest is what matters.
  const endsShort = byDay && lastDay[n - 1]! < quantile(usual, 0.05) - 0.03 && lastDay[n - 1]! < 0.93;
  const startsLate = byDay && firstDay[0]! > quantile(early, 0.95) + 0.03 && firstDay[0]! > 0.07;
  if (startsLate) out.push({ label: time.labels[0]!, why: `is only partly in the file, which starts on ${periodName(minDay(rows, dayOf), 'day')}` });
  else if (thin(0)) out.push({ label: time.labels[0]!, why: 'has far fewer rows than every other one' });
  if (endsShort) out.push({ label: time.labels[n - 1]!, why: `is only partly in the file, which ends on ${periodName(maxDay(rows, dayOf), 'day')}` });
  else if (thin(n - 1)) out.push({ label: time.labels[n - 1]!, why: 'has far fewer rows than every other one' });
  return out;
}
const minDay = (rows: number[], dayOf: Int32Array) => rows.reduce((m, r) => Math.min(m, dayOf[r]!), Infinity);
const maxDay = (rows: number[], dayOf: Int32Array) => rows.reduce((m, r) => Math.max(m, dayOf[r]!), -Infinity);

function buildSplit(rows: number[], grid: Grid, column: Column): (Split & { merged: number }) | undefined {
  const spellings = new Map<string, Map<string, number>>();
  const keyOf = (raw: string) => raw.replace(/\s+/g, ' ').trim().toLowerCase();
  let filled = 0;
  for (const r of rows) {
    const raw = grid[r]![column.i] ?? '';
    if (isMissing(raw)) continue;
    filled++;
    const key = keyOf(raw);
    let forms = spellings.get(key);
    if (!forms) {
      if (spellings.size >= 40) return undefined;
      spellings.set(key, (forms = new Map()));
    }
    forms.set(raw.trim(), (forms.get(raw.trim()) ?? 0) + 1);
  }
  if (spellings.size < 2 || filled < rows.length * 0.6 || rows.length / spellings.size < 3) return undefined;
  const keys = [...spellings.keys()];
  const index = new Map(keys.map((key, i) => [key, i]));
  const names = keys.map((key) => cleanLabel([...spellings.get(key)!].sort((a, b) => b[1] - a[1])[0]![0], 22) || 'no name');
  const merged = keys.reduce((sum, key) => sum + new Set([...spellings.get(key)!.keys()].map((s) => s.replace(/\s+/g, ' '))).size - 1, 0);
  const of = new Int32Array(grid.length).fill(-1);
  for (const r of rows) {
    const raw = grid[r]![column.i] ?? '';
    if (!isMissing(raw)) of[r] = index.get(keyOf(raw))!;
  }
  return { name: column.name, names, of, merged };
}

/** Biggest group first, so "the other groups" are always the small ones. */
function orderSplit(model: Model, split: Split) {
  const totals = split.names.map(() => 0);
  const counts = split.names.map(() => 0);
  split.of.forEach((g, i) => {
    if (g < 0) return;
    totals[g]! += Math.abs(model.value[i]!);
    counts[g]!++;
  });
  const order = split.names
    .map((_, g) => g)
    .filter((g) => counts[g]! > 0)
    .sort((a, b) => (model.agg === 'mean' ? counts[b]! - counts[a]! : totals[b]! - totals[a]!));
  const place = new Int32Array(split.names.length).fill(-1);
  order.forEach((g, i) => (place[g] = i));
  split.names = order.map((g) => split.names[g]!);
  split.of = split.of.map((g) => (g < 0 ? -1 : place[g]!));
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 0.002);

/** Rows labelled as a total: "Total", "Grand total", "Subtotal North", or "North total" beside North. */
function labelledTotals(rows: number[], grid: Grid, columns: Column[]): Set<number> {
  const out = new Set<number>();
  const texts = columns.filter((c) => c.kind === 'text' || c.kind === 'date' || c.kind === 'id');
  const seen = new Set<string>();
  const waiting: [row: number, prefix: string][] = [];
  for (const r of rows) {
    for (const c of texts) {
      const cell = grid[r]![c.i] ?? '';
      if (isTotalWord(cell)) out.add(r);
      const prefix = /^(.+?)\s+totals?$/i.exec(cell.trim())?.[1];
      if (prefix) waiting.push([r, prefix.toLowerCase()]);
      else if (cell !== '' && seen.size < 5000) seen.add(cell.trim().toLowerCase());
    }
  }
  for (const [r, prefix] of waiting) if (seen.has(prefix)) out.add(r);
  return out;
}

/**
 * Columns where "Total" is a name, such as a petrol brand: on full rows like all
 * the others, and well below the sum of the rows that share its date and its
 * other names, which a real total can't be.
 */
function namedTotal(rows: number[], grid: Grid, columns: Column[], totals: Set<number>): { column: Column; own: number[] }[] {
  const names = columns.filter((c) => (c.kind === 'text' || c.kind === 'date') && c.fill > 0.9);
  const at = (r: number, i: number) => (grid[r]![i] ?? '').trim();
  const numbers = columns.filter((c) => c.kind === 'number').map(({ i }) => ({ i, comma: usesDecimalComma(sample(rows, 4000).map((r) => at(r, i))) }));
  const parts = rows.filter((r) => !totals.has(r));
  return columns.flatMap((column) => {
    const own = column.kind === 'text' ? [...totals].filter((r) => /^totals?$/i.test(at(r, column.i))) : [];
    const keys = names.filter((c) => c !== column);
    if (own.length < 3 || numbers.length === 0 || own.some((r) => keys.some((c) => isMissing(at(r, c.i)) || isTotalWord(at(r, c.i))))) return [];
    let [blocks, below] = [0, 0];
    for (const r of sample(own, 24)) {
      const block = parts.filter((p) => keys.every((c) => at(p, c.i) === at(r, c.i)));
      if (block.length < 2) continue;
      blocks++;
      const less = ({ i, comma }: { i: number; comma: boolean }) => {
        const amounts = block.map((p) => parseNumber(at(p, i), comma)?.value ?? 0);
        const [mine, sum] = [parseNumber(at(r, i), comma)?.value ?? NaN, amounts.reduce((a, b) => a + b, 0)];
        return amounts.every((v) => v >= 0) && mine < 0.9 * sum;
      };
      if (numbers.every(less)) below++;
    }
    return blocks >= 3 && below >= blocks * 0.6 ? [{ column, own }] : [];
  });
}

/** An unlabelled last line, with blanks where names should be, that equals everything above it. */
function lastLineTotal(rows: number[], grid: Grid, columns: Column[], value: Float64Array): number | undefined {
  const last = rows[rows.length - 1];
  if (last === undefined || rows.length < 9) return undefined;
  const named = columns.filter((c) => c.kind !== 'number' && c.fill > 0.9);
  if (!named.some((c) => isMissing(grid[last]![c.i]))) return undefined;
  const sum = rows.slice(0, -1).reduce((s, r) => s + value[r]!, 0);
  return close(value[last]!, sum) ? last : undefined;
}

/** Rows of a group such as "All regions" that equals the other groups added up, period by period. */
function groupTotals(rows: number[], value: Float64Array, period: Int32Array, splits: Split[]): Set<number> {
  const out = new Set<number>();
  for (const split of splits) {
    split.names.forEach((name, g) => {
      if (!maybeTotalWord(name)) return;
      const own = new Map<number, number>();
      const rest = new Map<number, number>();
      for (const r of rows) {
        const into = split.of[r] === g ? own : rest;
        into.set(period[r]!, (into.get(period[r]!) ?? 0) + value[r]!);
      }
      const matches = [...own].filter(([p, sum]) => close(sum, rest.get(p) ?? NaN)).length;
      if (own.size > 0 && matches >= own.size * 0.9) for (const r of rows) if (split.of[r] === g) out.add(r);
    });
  }
  return out;
}
