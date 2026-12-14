/**
 * Turns the picker rows (column, condition, value) into a DuckDB WHERE clause.
 * Pure and DOM-free so it can be unit tested. Values are always written as
 * escaped literals, never pasted in raw, so a value like `O'Brien` or
 * `'; DROP TABLE` is just text to match.
 */

/** The broad family of a column, which decides the conditions offered. */
export type Family = 'text' | 'number' | 'date' | 'boolean';

export interface Column {
  name: string;
  /** DuckDB's own type name, such as BIGINT or VARCHAR. */
  type: string;
  family: Family;
}

export type Op =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'not_contains'
  | 'starts'
  | 'ends'
  | 'in'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'before'
  | 'after'
  | 'is_true'
  | 'is_false'
  | 'empty'
  | 'not_empty';

export interface Criterion {
  column: string;
  op: Op;
  value: string;
  /** The upper bound, for `between`. */
  value2?: string;
}

export type Match = 'all' | 'any';

/** What each condition is called in the picker, per column family. */
export const OPS: Record<Family, { op: Op; label: string }[]> = {
  text: [
    { op: 'eq', label: 'is' },
    { op: 'neq', label: 'is not' },
    { op: 'contains', label: 'contains' },
    { op: 'not_contains', label: 'does not contain' },
    { op: 'starts', label: 'starts with' },
    { op: 'ends', label: 'ends with' },
    { op: 'in', label: 'is one of' },
    { op: 'empty', label: 'is empty' },
    { op: 'not_empty', label: 'is not empty' },
  ],
  number: [
    { op: 'eq', label: '=' },
    { op: 'neq', label: '≠' },
    { op: 'gt', label: '>' },
    { op: 'gte', label: '≥' },
    { op: 'lt', label: '<' },
    { op: 'lte', label: '≤' },
    { op: 'between', label: 'between' },
    { op: 'empty', label: 'is empty' },
    { op: 'not_empty', label: 'is not empty' },
  ],
  date: [
    { op: 'eq', label: 'is on' },
    { op: 'before', label: 'is before' },
    { op: 'after', label: 'is after' },
    { op: 'between', label: 'is between' },
    { op: 'empty', label: 'is empty' },
    { op: 'not_empty', label: 'is not empty' },
  ],
  boolean: [
    { op: 'is_true', label: 'is yes' },
    { op: 'is_false', label: 'is no' },
    { op: 'empty', label: 'is empty' },
  ],
};

/** Conditions that take no value. */
export const NO_VALUE: ReadonlySet<Op> = new Set(['is_true', 'is_false', 'empty', 'not_empty']);

export const FAMILY_LABEL: Record<Family, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  boolean: 'Yes/No',
};

export function familyOf(duckType: string): Family {
  const t = duckType.toUpperCase();
  if (t === 'BOOLEAN') return 'boolean';
  if (/^(DATE|TIMESTAMP|TIME)/.test(t)) return 'date';
  if (/^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|REAL|DOUBLE|DECIMAL)/.test(t))
    return 'number';
  return 'text';
}

export const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
export const quoteText = (value: string) => `'${value.replace(/'/g, "''")}'`;

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;

/** Why a row can't be turned into SQL yet, or undefined when it can. */
export function problemWith(criterion: Criterion, column: Column | undefined): string | undefined {
  if (!column) return 'Pick a column';
  if (NO_VALUE.has(criterion.op)) return undefined;
  const values = criterion.op === 'between' ? [criterion.value, criterion.value2 ?? ''] : [criterion.value];
  if (values.some((v) => v.trim() === '')) return 'Type a value';
  if (column.family === 'number' && values.some((v) => !NUMBER.test(v.trim()))) return 'Type a number';
  if (column.family === 'date' && values.some((v) => !DATE.test(v.trim()))) return 'Use a date like 2026-01-31';
  return undefined;
}

function literal(value: string, column: Column): string {
  const v = value.trim();
  if (column.family === 'number') return v;
  if (column.family === 'date') return `${column.type.toUpperCase().startsWith('DATE') ? 'DATE' : 'TIMESTAMP'} ${quoteText(v)}`;
  return quoteText(value);
}

/** One criterion as a SQL condition. Assumes `problemWith` found nothing. */
export function conditionSql(criterion: Criterion, column: Column): string {
  const col = quoteIdent(column.name);
  const text = `CAST(${col} AS VARCHAR)`;
  const lit = (v: string) => literal(v, column);
  // Text matching ignores case: people type "cape town" for "Cape Town".
  const lower = (v: string) => `lower(${quoteText(v)})`;
  const { op, value } = criterion;
  switch (op) {
    case 'eq':
      return column.family === 'text' ? `lower(${text}) = ${lower(value)}` : `${col} = ${lit(value)}`;
    case 'neq':
      return column.family === 'text'
        ? `(${col} IS NULL OR lower(${text}) <> ${lower(value)})`
        : `(${col} IS NULL OR ${col} <> ${lit(value)})`;
    case 'contains':
      return `contains(lower(${text}), ${lower(value)})`;
    case 'not_contains':
      return `(${col} IS NULL OR NOT contains(lower(${text}), ${lower(value)}))`;
    case 'starts':
      return `starts_with(lower(${text}), ${lower(value)})`;
    case 'ends':
      return `suffix(lower(${text}), ${lower(value)})`;
    case 'in': {
      const items = value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
        .map(lower);
      return `lower(${text}) IN (${items.join(', ')})`;
    }
    case 'gt':
    case 'after':
      return `${col} > ${lit(value)}`;
    case 'gte':
      return `${col} >= ${lit(value)}`;
    case 'lt':
    case 'before':
      return `${col} < ${lit(value)}`;
    case 'lte':
      return `${col} <= ${lit(value)}`;
    case 'between':
      return `${col} BETWEEN ${lit(value)} AND ${lit(criterion.value2 ?? '')}`;
    case 'is_true':
      return `${col} = TRUE`;
    case 'is_false':
      return `${col} = FALSE`;
    case 'empty':
      return column.family === 'text' ? `(${col} IS NULL OR trim(${text}) = '')` : `${col} IS NULL`;
    case 'not_empty':
      return column.family === 'text' ? `(${col} IS NOT NULL AND trim(${text}) <> '')` : `${col} IS NOT NULL`;
  }
}

/**
 * The WHERE clause for every complete row, joined by AND (match all) or OR
 * (match any). Incomplete rows are left out, so the count stays live while
 * someone is still typing. Returns '' when nothing filters yet.
 */
export function whereSql(criteria: Criterion[], columns: Column[], match: Match): string {
  const byName = new Map(columns.map((c) => [c.name, c]));
  const parts = criteria
    .filter((c) => !problemWith(c, byName.get(c.column)))
    .map((c) => conditionSql(c, byName.get(c.column)!));
  if (parts.length === 0) return '';
  return parts.length === 1 ? parts[0]! : parts.map((p) => `(${p})`).join(match === 'all' ? '\n  AND ' : '\n  OR ');
}

/** The full query as shown behind "Show query", reading from the file by name. */
export function displaySql(fileName: string, where: string): string {
  return `SELECT *\nFROM ${quoteText(fileName)}${where ? `\nWHERE ${where}` : ''};`;
}

// ── Nested JSON ──────────────────────────────────────────────────────────────

/** The fields of a DuckDB STRUCT type, such as `STRUCT(a INTEGER, "b c" VARCHAR)`, or undefined. */
export function structFields(type: string): { name: string; type: string }[] | undefined {
  const t = type.trim();
  if (!/^STRUCT\(/i.test(t) || !t.endsWith(')')) return undefined;
  const body = t.slice(t.indexOf('(') + 1, -1);
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '(') depth++;
    else if (!quoted && ch === ')') depth--;
    else if (!quoted && depth === 0 && ch === ',') {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts.map((part) => {
    const p = part.trim();
    const match = p.startsWith('"') ? /^"((?:[^"]|"")*)"\s+([\s\S]+)$/.exec(p) : /^(\S+)\s+([\s\S]+)$/.exec(p);
    return { name: match![1]!.replace(/""/g, '"'), type: match![2]!.trim() };
  });
}

/**
 * A SELECT list that turns nested objects into dotted columns
 * (`"address"."city" AS "address.city"`), up to `depth` levels, so the
 * pickers can reach inner fields. Lists stay as they are. Returns undefined
 * when no column is an object.
 */
export function flattenSelect(columns: { name: string; type: string }[], depth = 3): string[] | undefined {
  if (!columns.some((c) => structFields(c.type))) return undefined;
  const out: string[] = [];
  const walk = (path: string[], type: string) => {
    const fields = path.length < depth ? structFields(type) : undefined;
    if (!fields) {
      const expr = path.map(quoteIdent).join('.');
      out.push(path.length === 1 ? expr : `${expr} AS ${quoteIdent(path.join('.'))}`);
      return;
    }
    for (const field of fields) walk([...path, field.name], field.type);
  };
  for (const c of columns) walk([c.name], c.type);
  return out;
}

// ── Downloads ────────────────────────────────────────────────────────────────

export type ExportFormat = 'csv' | 'json';

/** The COPY statement that writes the matching rows: CSV with a header, or JSON Lines. */
export function copySql(where: string, format: ExportFormat, target: string): string {
  const options = format === 'csv' ? 'FORMAT csv, HEADER' : 'FORMAT json';
  return `COPY (SELECT * FROM data${where ? ` WHERE ${where}` : ''}) TO ${quoteText(target)} (${options})`;
}
