/**
 * Matching without copying the files: a match keeps only which rows pair up
 * (`m_pairs`: A's row number, B's row number, the group, and for reconcile the
 * checks that failed), 13 to 29 bytes a row. Whole rows are read back from the
 * two files a slice at a time, for the preview and the downloads.
 *
 * Every function here is pure: it builds SQL and never runs it (./result.ts
 * does). The rows a slice gives are those of lookupSql, compareSql and
 * reconcileSql in ./sql.ts, in the same order; those stay as the reference.
 */
import { quoteIdent } from '../filter/query';
import {
  checkValue,
  compareSql,
  joinOn,
  keyCols,
  keyList,
  lookupSql,
  notNull,
  reconcileSql,
  valuesAgree,
  type Check,
  type KeyPair,
  type Side,
} from './sql';

/** Where a file's rows are read from, and what numbers them (`row`, from 0, in file order). */
export interface Source {
  from: string;
  /** SQL for a row's number. The file is always given the alias `a` or `b`. */
  row: string;
  columns: string[];
}
export type Sources = Record<Side, Source>;

/** Everything that decides a match's result. */
export type Match = { keys: KeyPair[]; clean: boolean; bName: string } & (
  | { goal: 'lookup'; bring: string[]; repeat: boolean }
  | { goal: 'compare' }
  | { goal: 'reconcile'; checks: Check[]; duplicates: boolean }
);

export const PAIRS = 'm_pairs';
/** One slice of the result: its pairs, and its whole rows. */
export const SLICE = 'm_slice';
export const ROWS = 'm_rows';
/** An empty table with the result's columns. */
const SHAPE = 'm_shape';
const REPEATED = 'm_repeated';
/** B's rows for several slices in a row, read together. */
export const AHEAD = 'm_ahead';
/** The different amounts of a big result, largest difference first: a pair per failed number check, `f` its place in the checks. */
export const AMOUNTS = 'm_amounts';

/** The groups of each goal, as they appear in the result; `grp` in the pairs table is the position here. */
export const GROUPS = {
  lookup: ['matched', 'missing'],
  compare: ['both', 'only A', 'only B'],
  reconcile: ['agree', 'differ', 'only_a', 'only_b', 'duplicate'],
} as const;

/** The same result as one query over whole rows, as Match ran it before pairs. */
export function referenceSql(m: Match): string {
  if (m.goal === 'lookup') return lookupSql(m);
  return m.goal === 'compare' ? compareSql(m) : reconcileSql(m);
}

const file = (side: Side, src: Sources) => `${src[side].from} ${side}`;

/** A file's row numbers and cleaned keys, with more columns if asked. */
const keyed = (side: Side, m: Match, src: Sources, more = '') =>
  `SELECT ${src[side].row} AS r, ${keyCols(side, m.keys, m.clean)}${more} FROM ${file(side, src)}`;

/** The failed checks as bits, one per check: 4 bytes a row up to 32 checks, 16 bytes up to 127. */
const bitsType = (n: number) => (n <= 32 ? 'UINTEGER' : 'HUGEINT');
const bit = (i: number, n: number) => `${1n << BigInt(i)}::${bitsType(n)}`;

/** For a reconciled pair that differs: whether a number check failed. */
export function amountFailed(checks: Check[]): string {
  return `(${amountsFailed(checks)} > 0)`;
}

/** How many number checks failed. */
export function amountsFailed(checks: Check[]): string {
  const mask = checks.reduce((bits, c, i) => (c.kind === 'number' ? bits | (1n << BigInt(i)) : bits), 0n);
  return `bit_count(failed & ${mask}::${bitsType(checks.length)})`;
}

/** Builds the pairs table, in the result's order: A's rows as in the file, then B's own rows. */
export function pairsSql(m: Match, src: Sources): string {
  const make = (select: string) => `CREATE OR REPLACE TEMP TABLE ${PAIRS} AS SELECT ra::UINTEGER AS ra, rb::UINTEGER AS rb, ${select} ORDER BY ra NULLS LAST, rb NULLS LAST;`;
  const on = joinOn('A', 'B', m.keys);

  if (m.goal === 'lookup') {
    const all = keyed('b', m, src);
    const B = m.repeat ? all : `SELECT ${keyList(m.keys)}, min(r) AS r FROM (${all}) t WHERE ${notNull('t', m.keys)} GROUP BY ${keyList(m.keys)}`;
    return make(`(rb IS NULL)::UTINYINT AS grp FROM (SELECT A.r AS ra, B.r AS rb FROM (${keyed('a', m, src)}) A LEFT JOIN (${B}) B ON ${on})`);
  }
  if (m.goal === 'compare') {
    return make(
      `(CASE WHEN ra IS NULL THEN 2 WHEN rb IS NULL THEN 1 ELSE 0 END)::UTINYINT AS grp FROM (` +
        `SELECT A.r AS ra, B.r AS rb FROM (${keyed('a', m, src)}) A FULL OUTER JOIN (${keyed('b', m, src)}) B ON ${on})`,
    );
  }

  const { checks } = m;
  const values = (side: Side) => checks.map((c, i) => `, ${checkValue(`${side}.${quoteIdent(c[side])}`, c.kind, m.clean)} AS v${i}`).join('');
  const bits = checks.map((c, i) => `CASE WHEN ${valuesAgree(`A.v${i}`, `B.v${i}`, c)} THEN 0::${bitsType(checks.length)} ELSE ${bit(i, checks.length)} END`).join(' | ') || '0::UINTEGER';
  const key = m.keys.map((_, i) => `coalesce(A.__m_k${i}, B.__m_k${i}) AS __m_k${i}`).join(', ');
  const joined =
    `SELECT A.r AS ra, B.r AS rb, CASE WHEN A.r IS NULL OR B.r IS NULL THEN 0 ELSE ${bits} END AS failed${m.duplicates ? `, ${key}` : ''} FROM ` +
    `(${keyed('a', m, src, values('a'))}) A FULL OUTER JOIN (${keyed('b', m, src, values('b'))}) B ON ${on}`;
  const group = (repeated: string) =>
    `(CASE ${repeated}WHEN ra IS NULL THEN 3 WHEN rb IS NULL THEN 2 WHEN failed = 0 THEN 0 ELSE 1 END)::UTINYINT AS grp, failed`;
  if (!m.duplicates) return make(`${group('')} FROM (${joined})`);
  // A row whose key repeats in either file is a duplicate; finding those keys
  // first keeps the join narrow.
  const repeats = (side: Side) =>
    `SELECT ${keyList(m.keys)} FROM (${keyed(side, m, src)}) t WHERE ${notNull('t', m.keys)} GROUP BY ${keyList(m.keys)} HAVING count(*) > 1`;
  return (
    `CREATE OR REPLACE TEMP TABLE ${REPEATED} AS ${repeats('a')};\nINSERT INTO ${REPEATED} ${repeats('b')};\n` +
    make(`${group('WHEN again THEN 4 ')} FROM (SELECT J.*, D.again FROM (${joined}) J LEFT JOIN (SELECT DISTINCT *, true AS again FROM ${REPEATED}) D ON ${joinOn('J', 'D', m.keys)})`) +
    `\nDROP TABLE ${REPEATED};`
  );
}

/** How many rows a match gives when keys repeat in both files (`n`), without making them. */
export function pairCountSql(m: Match, src: Sources): string {
  const counted = (side: Side) =>
    `SELECT ${keyList(m.keys)}, count(*) AS n FROM (${keyed(side, m, src)}) t WHERE ${notNull('t', m.keys)} GROUP BY ${keyList(m.keys)}`;
  return `SELECT coalesce(sum(A.n::DOUBLE * B.n), 0) AS n FROM (${counted('a')}) A JOIN (${counted('b')}) B ON ${joinOn('A', 'B', m.keys)}`;
}

/**
 * An empty table with the result's column names and types, taken from the
 * reference query itself, so name clashes come out exactly the same.
 */
export function shapeSql(m: Match): string {
  const sql = referenceSql(m);
  const at = sql.lastIndexOf(';\n') + 2;
  return `${sql.slice(0, at)}CREATE OR REPLACE TEMP TABLE ${SHAPE} AS ${sql.slice(at)} LIMIT 0;`;
}

/** A file's columns in the order the result has them: B's own names first, then those A has too. */
function bOrder(m: Match, src: Sources): string[] {
  const inA = new Set(src.a.columns);
  const cols = m.goal === 'lookup' ? m.bring.filter((c) => c !== '') : src.b.columns;
  return [...cols.filter((c) => !inA.has(c)), ...cols.filter((c) => inA.has(c))];
}

/** Puts the different amounts in order, reading only the checked number columns of the two files. */
export function amountsSql(checks: Check[], src: Sources): string {
  const numbers = checks.map((c, i) => ({ c, i })).filter(({ c }) => c.kind === 'number');
  const values = (s: Side) =>
    `(SELECT ${src[s].row} AS r${numbers.map(({ c, i }) => `, TRY_CAST(${s}.${quoteIdent(c[s])} AS DOUBLE) AS v${i}`).join('')} FROM ${file(s, src)})`;
  const each = numbers.map(({ i }) => `CASE WHEN p.failed & ${bit(i, checks.length)} <> 0 THEN {f: ${i}, d: abs(A.v${i} - B.v${i})} END`);
  return (
    `CREATE OR REPLACE TEMP TABLE ${AMOUNTS} AS SELECT ra, rb, grp, failed, u.f::UTINYINT AS f FROM (` +
    `SELECT p.*, unnest([${each.join(', ')}]) AS u FROM (SELECT rowid AS place, * FROM ${PAIRS} WHERE grp = 1 AND ${amountFailed(checks)}) p ` +
    `JOIN ${values('a')} A ON A.r = p.ra JOIN ${values('b')} B ON B.r = p.rb) WHERE u IS NOT NULL ORDER BY u.d DESC NULLS LAST, place, u.f;`
  );
}

/** Picks the pairs of one slice: those from row `lo` up to `hi` of `table` that pass `where`, at most `limit`. */
export function takeSliceSql(lo: number, hi: number, where = '', limit = 0, table = PAIRS): string {
  return (
    `CREATE OR REPLACE TEMP TABLE ${SLICE} AS SELECT rowid AS pos, * FROM ${table} WHERE rowid >= ${lo} AND rowid < ${hi}` +
    `${where ? ` AND ${where}` : ''} ORDER BY rowid${limit ? ` LIMIT ${limit}` : ''};\n` +
    `SELECT min(ra) AS a_lo, max(ra) AS a_hi, min(rb) AS b_lo, max(rb) AS b_hi FROM ${SLICE}`
  );
}

export type Range = { a_lo: unknown; a_hi: unknown; b_lo: unknown; b_hi: unknown };

/**
 * Reads B's rows for the pairs from row `lo` up to `hi`. In A's order B's rows
 * are scattered over its whole file, so each read is a pass over all of it:
 * reading for several slices at once saves most of a big download's time.
 */
export function readAheadSql(m: Match, src: Sources, lo: number, hi: number, where = '', table = PAIRS): string {
  const pairs = `SELECT rb FROM ${table} WHERE rowid >= ${lo} AND rowid < ${hi}${where ? ` AND ${where}` : ''} AND rb IS NOT NULL`;
  return `CREATE OR REPLACE TEMP TABLE ${AHEAD} AS SELECT * FROM (${numbered('b', bOrder(m, src), src)}) WHERE r IN (${pairs});`;
}

/** A file's rows as `r`, `c0`, `c1`… */
const numbered = (s: Side, columns: string[], src: Sources) =>
  `SELECT ${src[s].row} AS r${columns.map((c, i) => `, ${s}.${quoteIdent(c)} AS c${i}`).join('')} FROM ${file(s, src)}`;

/**
 * Reads the slice's whole rows back from both files, into a table that looks
 * like the reference query's result. With `ahead`, B's rows were read already.
 */
export function readSliceSql(m: Match, src: Sources, range: Range, ahead = false): string {
  const side = (s: Side, columns: string[]) => {
    const [lo, hi] = [range[`${s}_lo`], range[`${s}_hi`]];
    // The range lets Parquet skip row groups; the IN keeps the join to the rows wanted.
    const wanted = lo == null ? 'false' : `r BETWEEN ${Number(lo)} AND ${Number(hi)} AND r IN (SELECT r${s} FROM ${SLICE})`;
    const rows = ahead && s === 'b' ? AHEAD : `(${numbered(s, columns, src)})`;
    return `LEFT JOIN (SELECT * FROM ${rows} WHERE ${wanted}) ${s.toUpperCase()} ON ${s.toUpperCase()}.r = p.r${s}`;
  };
  const bCols = bOrder(m, src);
  const groups = `CASE p.grp ${GROUPS[m.goal].map((g, i) => `WHEN ${i} THEN '${g}'`).join(' ')} END`;
  const extra =
    m.goal === 'lookup'
      ? []
      : m.goal === 'compare'
        ? [groups]
        : [
            groups,
            m.checks.length
              ? `list_filter([${m.checks.map((c, i) => `CASE WHEN p.failed & ${bit(i, m.checks.length)} <> 0 THEN '${c.a.replace(/'/g, "''")}' END`).join(', ')}], x -> x IS NOT NULL)`
              : '[]::VARCHAR[]',
          ];
  const select = [...extra, ...src.a.columns.map((_, i) => `A.c${i}`), ...bCols.map((_, i) => `B.c${i}`)];
  return (
    `CREATE OR REPLACE TEMP TABLE ${ROWS} AS SELECT * FROM ${SHAPE};\n` +
    `INSERT INTO ${ROWS} SELECT ${select.join(', ')} FROM ${SLICE} p ${side('a', src.a.columns)} ${side('b', bCols)} ORDER BY p.pos;`
  );
}

/** Sums one number column of a file per group, over the result's rows in order (a file row counts once per result row). */
export function groupSumSql(side: Side, column: string, src: Sources, group = 'grp'): string {
  return (
    `SELECT ${group} AS grp, coalesce(sum(f.v), 0) AS s FROM ${PAIRS} p LEFT JOIN ` +
    `(SELECT ${src[side].row} AS r, TRY_CAST(${side}.${quoteIdent(column)} AS DOUBLE) AS v FROM ${file(side, src)}) f ON f.r = p.r${side} GROUP BY 1`
  );
}

/** Pairs per block of the pairs table, to cut a group into slices without scanning it once per slice. */
export const blocksSql = (block: number, where = '', table = PAIRS) =>
  `SELECT (rowid // ${block})::BIGINT AS block, count(*) AS n, count(rb) AS b FROM ${table}${where ? ` WHERE ${where}` : ''} GROUP BY 1 ORDER BY 1`;

export interface Window {
  lo: number;
  hi: number;
  rows: number;
  /** How many of them have a row of B. */
  b: number;
}

/** Joins neighbouring blocks into slices of at most `most` rows (a block never holds more than that). */
export function windows(blocks: { block: number; n: number; b: number }[], block: number, most: number): Window[] {
  const out: Window[] = [];
  for (const { block: at, n, b } of blocks) {
    const last = out.at(-1);
    if (last && last.rows + n <= most) {
      last.hi = (at + 1) * block;
      last.rows += n;
      last.b += b;
    } else out.push({ lo: at * block, hi: (at + 1) * block, rows: n, b });
  }
  return out;
}
