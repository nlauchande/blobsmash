/**
 * The SQL around a model: measuring columns, taking the rows to learn from,
 * checking a second file, and putting the guesses next to its rows. Pure
 * functions; names are quoted and nothing from a file is pasted in raw.
 */
import type { Column } from '../filter/query';
import { quoteIdent, quoteText } from '../filter/query';
import type { ColumnSpec } from './frame';
import { SEED } from './limits';

/** How a column is read for learning. `time` is a time of day, learned as a number. */
export type Reading = 'number' | 'date' | 'time' | 'category';

/** The kind of column each reading becomes in the table a model learns from. */
export const KIND: Record<Reading, ColumnSpec['kind']> = { number: 'number', time: 'number', date: 'date', category: 'category' };

export interface ColumnStats extends Column {
  /** Rows looked at, and how many of them have a value. */
  rows: number;
  filled: number;
  distinct: number;
  /** Average characters and words per value. */
  length: number;
  words: number;
  /** Share of the values that read as a number, for text columns. */
  numeric: number;
  /** Whether any value starts with a zero that a number would lose, such as 00123. */
  leadingZeros: boolean;
  /** Whether every value is a whole number, and the distance from lowest to highest. */
  whole: boolean;
  range: number;
}

/** Columns are measured on at most this many rows, picked at random. */
export const PROFILE_ROWS = 100_000;
/** The most rows a model learns from and is tested on, together. */
export const LEARN_ROWS = 200_000;
/** And the most cells, so a very wide table is sampled harder. */
export const LEARN_CELLS = 8_000_000;
/** With several answers there is one tree per answer each round, so those cells count that many times. */
const CLASS_CELLS = 24_000_000;

/** `answers`: how many different answers there are, or 1 when predicting a number. */
export function rowsToLearnFrom(columns: number, answers = 1): number {
  const trees = answers > 2 ? answers : 1;
  const cells = Math.min(LEARN_CELLS, CLASS_CELLS / trees);
  return Math.max(1000, Math.min(LEARN_ROWS, Math.floor(cells / Math.max(1, columns))));
}

const text = (name: string) => `CAST(${quoteIdent(name)} AS VARCHAR)`;
const nested = (type: string) => /[[(]/.test(type.replace(/^(DECIMAL|ENUM)\(.*\)$/i, '')) || /^(BLOB|MAP|JSON|BIT|UNION|INTERVAL|GEOMETRY)/i.test(type);

/** Lists, objects and raw bytes: nothing a model here can use. */
export const isUsable = (column: Pick<Column, 'type'>) => !nested(column.type);
export const isTime = (type: string) => /^TIME(?!STAMP)/i.test(type);

/** Text that holds a number, thousands commas allowed: " 1,250.50 " → 1250.5. */
function numberFromText(name: string): string {
  const t = `trim(${text(name)})`;
  return `TRY_CAST(CASE WHEN regexp_full_match(${t}, '-?[0-9]{1,3}(,[0-9]{3})+(\\.[0-9]*)?') THEN replace(${t}, ',', '') ELSE ${t} END AS DOUBLE)`;
}

/** One column as the model reads it. Values that don't fit become blanks. */
export function readingSql(column: Column, reading: Reading): string {
  const name = quoteIdent(column.name);
  switch (reading) {
    case 'number':
      return column.family === 'number' || column.family === 'boolean' ? `CAST(${name} AS DOUBLE)` : numberFromText(column.name);
    case 'date':
      return `epoch(${column.family === 'date' && !isTime(column.type) ? `CAST(${name} AS TIMESTAMP)` : `TRY_CAST(${text(column.name)} AS TIMESTAMP)`})`;
    case 'time':
      return `epoch(TRY_CAST(${text(column.name)} AS TIME))`;
    case 'category':
      // 1.0 and 1 are the same answer, whichever way a file wrote it.
      return column.family === 'number' && !/INT/i.test(column.type)
        ? `regexp_replace(${text(column.name)}, '\\.0+$', '')`
        : `NULLIF(trim(${text(column.name)}), '')`;
  }
}

const sample = (from: string, rows: number) => `(SELECT * FROM ${from}) USING SAMPLE reservoir(${rows} ROWS) REPEATABLE (${SEED})`;

/** A random part of a table to measure columns on. */
export const profileTableSql = (from: string, to: string, columns: Column[]) =>
  `CREATE OR REPLACE TABLE ${to} AS SELECT ${columns.map((c) => quoteIdent(c.name)).join(', ')} FROM ${sample(from, PROFILE_ROWS)}`;

/** One row holding every column's measurements, read back by `statsFrom`. */
export function profileSql(table: string, columns: Column[]): string {
  const parts = columns.map((column, i) => {
    const name = quoteIdent(column.name);
    const value = column.family === 'text' ? `NULLIF(trim(${text(column.name)}), '')` : name;
    // A list of numbers (BIGINT[]) starts with a number type's name, but isn't one.
    const isText = column.family === 'text' && isUsable(column);
    const isNumber = column.family === 'number' && isUsable(column);
    return [
      `count(${value}) AS filled_${i}`,
      `count(DISTINCT ${value}) AS distinct_${i}`,
      `${isText ? `coalesce(avg(length(${value})), 0)` : '0'} AS length_${i}`,
      `${isText ? `coalesce(avg(len(string_split_regex(${value}, '\\s+'))), 0)` : '0'} AS words_${i}`,
      `${isText ? `count(${numberFromText(column.name)})` : '0'} AS numeric_${i}`,
      `${isText ? `coalesce(bool_or(regexp_matches(${value}, '^0[0-9]')), false)` : 'false'} AS zeros_${i}`,
      `${isNumber ? `coalesce(bool_and(isfinite(CAST(${name} AS DOUBLE)) AND CAST(${name} AS DOUBLE) = floor(CAST(${name} AS DOUBLE))), false)` : 'false'} AS whole_${i}`,
      `${isNumber ? `coalesce(max(CAST(${name} AS DOUBLE)) - min(CAST(${name} AS DOUBLE)), 0)` : '0'} AS range_${i}`,
    ].join(', ');
  });
  return `SELECT count(*) AS n, ${parts.join(', ')} FROM ${table}`;
}

export function statsFrom(row: Record<string, unknown>, columns: Column[]): ColumnStats[] {
  const num = (key: string) => Number(row[key] ?? 0);
  return columns.map((column, i) => ({
    ...column,
    rows: num('n'),
    filled: num(`filled_${i}`),
    distinct: num(`distinct_${i}`),
    length: num(`length_${i}`),
    words: num(`words_${i}`),
    numeric: num(`filled_${i}`) ? num(`numeric_${i}`) / num(`filled_${i}`) : 0,
    leadingZeros: Boolean(row[`zeros_${i}`]),
    whole: Boolean(row[`whole_${i}`]),
    range: num(`range_${i}`),
  }));
}

export interface Used {
  column: Column;
  reading: Reading;
}

/** Column names inside the training table are positions, so odd names can't clash or need escaping later. */
const select = (used: Used[]) => used.map(({ column, reading }, i) => `${readingSql(column, reading)} AS c${i}`).join(', ');

/** The rows to learn from: those with an answer, at most `rows` of them, picked at random. `used[0]` is the answer. */
export function learnTableSql(from: string, to: string, used: Used[], rows: number): string {
  // USING SAMPLE runs before a WHERE next to it, so rows without an answer are dropped one level down.
  const answered = `SELECT * FROM (SELECT ${select(used)} FROM ${from}) WHERE c0 IS NOT NULL AND CAST(c0 AS VARCHAR) NOT IN ('nan', 'inf', '-inf')`;
  return `CREATE OR REPLACE TABLE ${to} AS SELECT * FROM (${answered}) USING SAMPLE reservoir(${rows} ROWS) REPEATABLE (${SEED})`;
}

/** How many rows have an answer, and each answer's count, most common first. */
export const answersSql = (from: string, answer: Used, limit = 60) =>
  `SELECT v, count(*) AS n FROM (SELECT ${readingSql(answer.column, answer.reading)} AS v FROM ${from}) WHERE v IS NOT NULL GROUP BY v ORDER BY n DESC, v LIMIT ${limit}`;

export const answeredSql = (from: string, answer: Used) =>
  `SELECT count(${readingSql(answer.column, answer.reading)}) AS n, count(*) AS total FROM ${from}`;

/** A slice of the second file, read the way the model learned its columns. */
export const sliceSql = (from: string, to: string, used: Used[], limit: number, offset: number) =>
  `CREATE OR REPLACE TABLE ${to} AS SELECT ${select(used)} FROM ${from} LIMIT ${limit} OFFSET ${offset}`;

/** Per column: cells with something in them, and cells that could be read as the model expects. */
export const fitSql = (from: string, used: Used[]) =>
  `SELECT ${used
    .map(({ column, reading }, i) => `count(NULLIF(trim(${text(column.name)}), '')) AS filled_${i}, count(${readingSql(column, reading)}) AS read_${i}`)
    .join(', ')} FROM ${from}`;

/** A name no column has yet: "predicted price", then "predicted price (2)". */
export function freeName(wanted: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let name = wanted;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${wanted} (${n})`;
  return name;
}

/**
 * The second file's rows with the guesses added, in the file's own order.
 * `guesses` has one row per row: `k` (which answer) and `p` (how sure), or
 * only `p` (the number). Labels are put back here, as text, so an answer such
 * as "01" never passes through a file that might read it as 1.
 */
export function resultSql(from: string, guesses: string, to: string, target: string, labels: string[] | undefined, columns: string[]): string {
  const name = freeName(`predicted ${target}`, columns);
  const added = labels
    ? `[${labels.map(quoteText).join(', ')}][CAST(g.k AS INTEGER) + 1] AS ${quoteIdent(name)}, g.p AS ${quoteIdent(freeName(`${name}: how sure`, columns))}`
    : `g.p AS ${quoteIdent(name)}`;
  return `CREATE OR REPLACE VIEW ${to} AS SELECT f.*, ${added} FROM ${from} f POSITIONAL JOIN ${guesses} g`;
}
