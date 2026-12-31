/**
 * The SQL behind Match two files. Every function here is pure: it builds SQL
 * over two DuckDB tables, `a` (the main file) and `b` (the file compared with),
 * and never runs it. Column names are quoted and values escaped with the same
 * helpers as Filter rows, so names and values in the files stay data.
 *
 * Names that are only used inside a query start with `__m_` or `__b__`.
 */
import { quoteIdent, quoteText } from '../filter/query';

export type Side = 'a' | 'b';

/** One pair of key columns: a column of A matched with a column of B. */
export interface KeyPair {
  a: string;
  b: string;
}

export type CheckKind = 'number' | 'date' | 'text';

/** A column of A that must agree with a column of B, within `tolerance` (amount or days). */
export interface Check {
  a: string;
  b: string;
  kind: CheckKind;
  tolerance: number;
}

export type Status = 'agree' | 'differ' | 'only_a' | 'only_b' | 'duplicate';

/**
 * The key of one column as text. With `clean`, case and surrounding spaces are
 * ignored, and keys made only of digits lose their leading zeros ("00123" =
 * "123" = 123; "0" stays "0"). Empty keys become NULL, so they never match.
 */
export function keyExpr(table: Side, column: string, clean: boolean): string {
  const raw = `CAST(${table}.${quoteIdent(column)} AS VARCHAR)`;
  if (!clean) return `nullif(${raw}, '')`;
  // Spaces anywhere are dropped: "600101 0000 037" is the same ID as "6001010000037".
  const k = `nullif(lower(replace(${raw}, ' ', '')), '')`;
  return `CASE WHEN regexp_full_match(${k}, '[0-9]+') THEN coalesce(nullif(ltrim(${k}, '0'), ''), '0') ELSE ${k} END`;
}

export const keyCols = (side: Side, keys: KeyPair[], clean: boolean) =>
  keys.map((k, i) => `${keyExpr(side, k[side], clean)} AS __m_k${i}`).join(', ');

export const joinOn = (left: string, right: string, keys: KeyPair[]) =>
  keys.map((_, i) => `${left}.__m_k${i} = ${right}.__m_k${i}`).join(' AND ');

export const notNull = (alias: string, keys: KeyPair[]) => keys.map((_, i) => `${alias}.__m_k${i} IS NOT NULL`).join(' AND ');

export const keyList = (keys: KeyPair[]) => keys.map((_, i) => `__m_k${i}`).join(', ');

/** A regex replacement text: the B file's name with `\` doubled, as an SQL string. */
const renameTo = (bName: string) => quoteText(`\\1 (${bName.replace(/\\/g, '\\\\')})`);

/**
 * B's columns, prefixed `__b__`, are renamed in two groups: those whose name A
 * doesn't have keep their name; those it has get B's file name in brackets.
 * The groups are worked out by DuckDB from the tables themselves (variables
 * set before the query), and each holds a placeholder column so neither is
 * ever empty. `only` limits B's columns to some of them.
 */
function renameSetup(only?: string[]): string {
  const bCols = only
    ? `SELECT unnest([${only.map(quoteText).join(', ') || "''"}]) AS n`
    : `SELECT column_name AS n FROM (DESCRIBE b)`;
  const group = (variable: string, placeholder: string, test: string) =>
    `SET VARIABLE ${variable} = (SELECT '^__b__(' || string_agg(regexp_escape(n), '|') || ')$' FROM ` +
    `(SELECT n FROM (${bCols}) WHERE n <> '' AND n ${test} (SELECT column_name FROM (DESCRIBE a)) UNION ALL SELECT '${placeholder}'));`;
  return group('__m_plain', '__m_p', 'NOT IN') + '\n' + group('__m_clash', '__m_c', 'IN') + '\n';
}

/** A's columns, then B's renamed, from a query whose B columns are `__b__` prefixed. */
function renamed(inner: string, bName: string, orderBy: string): string {
  return (
    `SELECT COLUMNS(c -> NOT starts_with(c, '__m_')) FROM (` +
    `SELECT COLUMNS(c -> NOT starts_with(c, '__b__')), ` +
    `COLUMNS(getvariable('__m_plain')) AS '\\1', ` +
    `COLUMNS(getvariable('__m_clash')) AS ${renameTo(bName)} FROM (${inner})) ORDER BY ${orderBy}`
  );
}

/** B's columns as `__b__name` (all, or `only` some), with the two placeholders the renaming needs. */
function bPrefixed(only?: string[]): string {
  const cols = only
    ? only.map((n) => `${quoteIdent(n)} AS ${quoteIdent(`__b__${n}`)}, `).join('')
    : `COLUMNS('^(.*)$') AS '__b__\\1', `;
  return `${cols}NULL AS __b____m_p, NULL AS __b____m_c`;
}

/**
 * Add details: every row of A, in its order, with B's `bring` columns where the
 * key matches. When a key repeats in B, the first of B's rows is used, unless
 * `repeat`, which repeats the A row once per match (like a SQL join).
 */
export function lookupSql(o: { keys: KeyPair[]; bring: string[]; clean: boolean; repeat: boolean; bName: string }): string {
  const { keys, bring, clean, repeat, bName } = o;
  const B = `SELECT ${bPrefixed(bring)}, ${keyCols('b', keys, clean)}, row_number() OVER () AS __m_rb FROM b`;
  const Bm = repeat ? B : `SELECT * FROM (${B}) QUALIFY row_number() OVER (PARTITION BY ${keyList(keys)} ORDER BY __m_rb) = 1`;
  const inner =
    `SELECT A.*, Bm.* EXCLUDE (${keyList(keys)}) FROM ` +
    `(SELECT a.*, ${keyCols('a', keys, clean)}, row_number() OVER () AS __m_ra FROM a) A ` +
    `LEFT JOIN (${Bm}) Bm ON ${joinOn('A', 'Bm', keys)}`;
  return renameSetup(bring) + renamed(inner, bName, '__m_ra, __m_rb');
}

/** Compare two lists: every row of both files, with `found_in` = both, only A or only B. */
export function compareSql(o: { keys: KeyPair[]; clean: boolean; bName: string }): string {
  const { keys, clean, bName } = o;
  const inner =
    `SELECT CASE WHEN A.__m_ra IS NULL THEN 'only B' WHEN B.__m_rb IS NULL THEN 'only A' ELSE 'both' END AS found_in, ` +
    `A.* , B.* FROM (SELECT a.*, ${keyCols('a', keys, clean)}, row_number() OVER () AS __m_ra FROM a) A ` +
    `FULL OUTER JOIN (SELECT ${bPrefixed()}, ${keyCols('b', keys, clean)}, row_number() OVER () AS __m_rb FROM b) B ` +
    `ON ${joinOn('A', 'B', keys)}`;
  return renameSetup() + renamed(inner, bName, '__m_ra NULLS LAST, __m_rb');
}

/** The value of a checked column as it is compared: a number, a date, or text (cleaned of case and outer spaces). */
export function checkValue(column: string, kind: CheckKind, clean: boolean): string {
  if (kind === 'number') return `TRY_CAST(${column} AS DOUBLE)`;
  if (kind === 'date') return `TRY_CAST(${column} AS DATE)`;
  return clean ? `nullif(lower(trim(CAST(${column} AS VARCHAR))), '')` : `CAST(${column} AS VARCHAR)`;
}

/** Whether two values from `checkValue` agree, within the check's tolerance. Never NULL. */
export function valuesAgree(x: string, y: string, check: Check): string {
  const tol = Number.isFinite(check.tolerance) ? Math.abs(check.tolerance) : 0;
  if (check.kind === 'number') return `((${x} IS NULL AND ${y} IS NULL) OR coalesce(abs(${x} - ${y}) <= ${tol} + 1e-9, false))`;
  if (check.kind === 'date') return `((${x} IS NULL AND ${y} IS NULL) OR coalesce(abs(date_diff('day', ${x}, ${y})) <= ${Math.round(tol)}, false))`;
  return `(${x} IS NOT DISTINCT FROM ${y})`;
}

function checkOk(check: Check, clean: boolean): string {
  return valuesAgree(
    checkValue(`A.${quoteIdent(check.a)}`, check.kind, clean),
    checkValue(`B.${quoteIdent(`__b__${check.b}`)}`, check.kind, clean),
    check,
  );
}

/**
 * Reconcile: rows that pair up on the key are checked; each row gets a
 * `status` (agree, differ, only_a, only_b, duplicate) and `failed`, the list
 * of A's columns whose check failed. A key that repeats on either side is a
 * duplicate and isn't checked.
 */
export function reconcileSql(o: { keys: KeyPair[]; checks: Check[]; clean: boolean; bName: string }): string {
  const { keys, checks, clean, bName } = o;
  const dup = `count(*) OVER (PARTITION BY ${keyList(keys)}) > 1 AND ${keys.map((_, i) => `__m_k${i} IS NOT NULL`).join(' AND ')}`;
  const A = `SELECT a.*, ${keyCols('a', keys, clean)}, row_number() OVER () AS __m_ra FROM a`;
  const B = `SELECT ${bPrefixed()}, ${keyCols('b', keys, clean)}, row_number() OVER () AS __m_rb FROM b`;
  const failed = checks.length
    ? `list_filter([${checks.map((c) => `CASE WHEN ${checkOk(c, clean)} THEN NULL ELSE ${quoteText(c.a)} END`).join(', ')}], x -> x IS NOT NULL)`
    : `[]::VARCHAR[]`;
  const paired = `A.__m_ra IS NOT NULL AND B.__m_rb IS NOT NULL`;
  const inner =
    `SELECT CASE WHEN coalesce(A.__m_dup, false) OR coalesce(B.__m_dup, false) THEN 'duplicate' ` +
    `WHEN A.__m_ra IS NULL THEN 'only_b' WHEN B.__m_rb IS NULL THEN 'only_a' ` +
    `WHEN len(${failed}) = 0 THEN 'agree' ELSE 'differ' END AS status, ` +
    `CASE WHEN ${paired} THEN ${failed} ELSE []::VARCHAR[] END AS failed, A.*, B.* ` +
    `FROM (SELECT *, ${dup} AS __m_dup FROM (${A})) A ` +
    `FULL OUTER JOIN (SELECT *, ${dup} AS __m_dup FROM (${B})) B ON ${joinOn('A', 'B', keys)}`;
  return renameSetup() + renamed(inner, bName, '__m_ra NULLS LAST, __m_rb');
}

/** Rows of A that find a match in B, and of B in A: `a_matched, a_rows, b_matched, b_rows`. */
export function matchCountSql(keys: KeyPair[], clean: boolean): string {
  const A = `(SELECT ${keyCols('a', keys, clean)} FROM a)`;
  const B = `(SELECT ${keyCols('b', keys, clean)} FROM b)`;
  return (
    `SELECT (SELECT count(*) FROM ${A} x WHERE EXISTS (SELECT 1 FROM ${B} y WHERE ${joinOn('x', 'y', keys)}))::BIGINT AS a_matched, ` +
    `(SELECT count(*) FROM a)::BIGINT AS a_rows, ` +
    `(SELECT count(*) FROM ${B} y WHERE EXISTS (SELECT 1 FROM ${A} x WHERE ${joinOn('x', 'y', keys)}))::BIGINT AS b_matched, ` +
    `(SELECT count(*) FROM b)::BIGINT AS b_rows`
  );
}

/**
 * Everything the setup step shows about a key, in one query that cleans each
 * file's keys once: rows of A and of B with a match on the other side, all
 * rows, and keys that repeat on each side with the rows they cover. On two
 * 10M-row files this replaces three queries that cleaned every key six times.
 */
export function keySummarySql(keys: KeyPair[], clean: boolean): string {
  const counted = (side: Side) =>
    `SELECT ${keyList(keys)}, count(*) AS n FROM (SELECT ${keyCols(side, keys, clean)} FROM ${side}) t ` +
    `WHERE ${notNull('t', keys)} GROUP BY ${keyList(keys)}`;
  return (
    `WITH ka AS MATERIALIZED (${counted('a')}), kb AS MATERIALIZED (${counted('b')}), ` +
    `j AS MATERIALIZED (SELECT ka.n AS na, kb.n AS nb FROM ka JOIN kb ON ${joinOn('ka', 'kb', keys)}) ` +
    `SELECT (SELECT coalesce(sum(na), 0) FROM j)::BIGINT AS a_matched, (SELECT count(*) FROM a)::BIGINT AS a_rows, ` +
    `(SELECT coalesce(sum(nb), 0) FROM j)::BIGINT AS b_matched, (SELECT count(*) FROM b)::BIGINT AS b_rows, ` +
    `(SELECT count(*) FROM ka WHERE n > 1)::BIGINT AS a_dup_keys, (SELECT coalesce(sum(n), 0) FROM ka WHERE n > 1)::BIGINT AS a_dup_rows, ` +
    `(SELECT count(*) FROM kb WHERE n > 1)::BIGINT AS b_dup_keys, (SELECT coalesce(sum(n), 0) FROM kb WHERE n > 1)::BIGINT AS b_dup_rows`
  );
}

/** Key values that appear more than once on one side (`keys`), and the rows they cover (`rows`). */
export function duplicateKeysSql(side: Side, keys: KeyPair[], clean: boolean): string {
  return (
    `SELECT count(*)::BIGINT AS keys, coalesce(sum(n), 0)::BIGINT AS rows FROM (` +
    `SELECT count(*) AS n FROM (SELECT ${keyCols(side, keys, clean)} FROM ${side}) t ` +
    `WHERE ${notNull('t', keys)} GROUP BY ${keyList(keys)} HAVING count(*) > 1)`
  );
}

/**
 * The name a column of B gets in a result: its own, or with B's file name in
 * brackets when A has a column of that name.
 */
export function bOutputName(name: string, aColumns: string[], bName: string): string {
  return aColumns.includes(name) ? `${name} (${bName})` : name;
}

/** A minus B as text, for a value that failed its check: an amount, or a number of days. */
export function differenceExpr(kind: 'number' | 'date', a: string, b: string): string {
  return kind === 'number'
    ? `CAST(round(TRY_CAST(${a} AS DOUBLE) - TRY_CAST(${b} AS DOUBLE), 6) AS VARCHAR)`
    : `CAST(date_diff('day', TRY_CAST(${b} AS DATE), TRY_CAST(${a} AS DATE)) AS VARCHAR) || ' days'`;
}

/** The groups that rows with status `differ` fall into. */
export type DifferGroup = 'amount' | 'other';

/** `amount` when any number check failed, else `other`. Reads the result's `failed` list. */
export function differGroupExpr(checks: Check[]): string {
  const numbers = checks.filter((c) => c.kind === 'number').map((c) => quoteText(c.a));
  return numbers.length ? `CASE WHEN list_has_any(failed, [${numbers.join(', ')}]) THEN 'amount' ELSE 'other' END` : `'other'`;
}

/** For ORDER BY: the largest difference first, whatever its sign. A missing amount comes last. */
export function largestFirstExpr(a: string, b: string): string {
  return `abs(TRY_CAST(${a} AS DOUBLE) - TRY_CAST(${b} AS DOUBLE)) DESC NULLS LAST`;
}

/**
 * One group of the rows that differ: a row per failed check, with both values
 * and A − B. The amounts come largest difference first, and name any other
 * column that differs in the same row. `table` holds a result as reconcileSql
 * gives it. `listed` is for a slice of a big result: rows picked and put in
 * order already, each with the name of its failed check as `__m_f`.
 */
export function differSql(o: {
  table: string;
  listed?: string;
  group: DifferGroup;
  keys: KeyPair[];
  checks: Check[];
  aColumns: string[];
  aName: string;
  bName: string;
}): string {
  const { table, group, checks } = o;
  const key = o.keys.map((k) => `CAST(${quoteIdent(k.a)} AS VARCHAR)`).join(` || ' · ' || `);
  const mine = checks.filter((c) => (group === 'amount' ? c.kind === 'number' : c.kind !== 'number'));
  if (!mine.length) return `(SELECT ${key} AS "key" FROM ${table} WHERE false)`;
  const inA = (c: Check) => quoteIdent(c.a);
  const inB = (c: Check) => quoteIdent(bOutputName(c.b, o.aColumns, o.bName));
  const pick = (value: (c: Check) => string) => `CASE __m_f ${mine.map((c) => `WHEN ${quoteText(c.a)} THEN ${value(c)}`).join(' ')} END`;
  const text = (v: string) => `CAST(${v} AS VARCHAR)`;
  const names = `[${mine.map((c) => quoteText(c.a)).join(', ')}]`;
  const amounts = group === 'amount';
  const from =
    o.listed ??
    `(SELECT *, unnest(failed) AS __m_f FROM ${table} WHERE status = 'differ' AND ${differGroupExpr(checks)} = ${quoteText(group)}) WHERE list_contains(${names}, __m_f)`;
  const sorted = amounts && !o.listed;
  return (
    `(SELECT ${key} AS "key", __m_f AS "column", ` +
    (amounts ? `array_to_string(list_filter(failed, x -> x <> __m_f), ', ') AS "also differs", ` : '') +
    `${pick((c) => text(inA(c)))} AS ${quoteIdent(`A · ${o.aName}`)}, ` +
    `${pick((c) => text(inB(c)))} AS ${quoteIdent(`B · ${o.bName}`)}, ` +
    `${pick((c) => (c.kind === 'text' ? 'NULL' : differenceExpr(c.kind, inA(c), inB(c))))} AS "A − B" FROM ${from}` +
    (sorted ? ` ORDER BY ${largestFirstExpr(pick((c) => `TRY_CAST(${inA(c)} AS DOUBLE)`), pick((c) => `TRY_CAST(${inB(c)} AS DOUBLE)`))}` : '') +
    `)`
  );
}

/** Runs the final SELECT of a built query into a temporary table, after its setup lines. */
export function asTable(sql: string, table: string): string {
  const at = sql.lastIndexOf(';\n');
  const [setup, select] = at < 0 ? ['', sql] : [sql.slice(0, at + 2), sql.slice(at + 2)];
  return `${setup}CREATE OR REPLACE TEMP TABLE ${quoteIdent(table)} AS ${select}`;
}
