/**
 * Shorthand for the eval set: small tables with made-up rows, and questions
 * with the plan a careful person would build by hand. Expected plans are
 * written out in full (real dates, real values), never read back from our own
 * date or value code, so a mistake there shows up as a wrong answer.
 */
import { familyOf, type Column, type Criterion, type Op } from '../../src/filter/query';
import type { Fn, Grain, Group, Plan } from '../../src/ask/plan';

/** The day every question is asked on: a Thursday. */
export const TODAY = '2026-05-14';

export type Tag =
  | 'plain' | 'typo' | 'relative' | 'negation' | 'list' | 'ambiguous' | 'refuse' | 'group' | 'top' | 'date' | 'or' | 'empty' | 'messy';

type Cell = string | number | boolean | null;
export interface Field {
  name: string;
  type: string;
  make: (random: () => number, row: number) => Cell;
}

export interface Case {
  q: string;
  /** Any one of these is right. 'cannot' means the page should say it can't answer. */
  want: (Plan | 'cannot')[];
  tags: Tag[];
}

export interface Table {
  id: string;
  fields: Field[];
  cases: Case[];
}

/** A small seeded generator (mulberry32), so the tables are the same on every run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Columns ──────────────────────────────────────────────────────────────────

const orNull = (p: number, make: Field['make']): Field['make'] => (r, i) => (r() < p ? null : make(r, i));
export const pick = (name: string, values: string[], empty = 0): Field => ({
  name, type: 'VARCHAR', make: orNull(empty, (r) => values[Math.floor(r() * values.length)]!),
});
export const int = (name: string, min: number, max: number, empty = 0): Field => ({
  name, type: 'BIGINT', make: orNull(empty, (r) => Math.round(min + r() * (max - min))),
});
export const money = (name: string, min: number, max: number, empty = 0): Field => ({
  name, type: 'DOUBLE', make: orNull(empty, (r) => Math.round((min + r() * (max - min)) * 100) / 100),
});
const between = (r: () => number, from: string, to: string) => {
  const [a, b] = [Date.parse(from), Date.parse(to)];
  return a + Math.floor(r() * ((b - a) / 86_400_000 + 1)) * 86_400_000;
};
export const day = (name: string, from: string, to: string, empty = 0): Field => ({
  name, type: 'DATE', make: orNull(empty, (r) => new Date(between(r, from, to)).toISOString().slice(0, 10)),
});
export const moment = (name: string, from: string, to: string, empty = 0): Field => ({
  name,
  type: 'TIMESTAMP',
  make: orNull(empty, (r) => new Date(between(r, from, to) + Math.floor(r() * 86_400) * 1000).toISOString().slice(0, 19).replace('T', ' ')),
});
export const yes = (name: string, p = 0.5, empty = 0): Field => ({ name, type: 'BOOLEAN', make: orNull(empty, (r) => r() < p) });
export const code = (name: string, prefix: string, from = 1000): Field => ({ name, type: 'VARCHAR', make: (_, i) => `${prefix}${from + i}` });

export const columnsOf = (t: Table): Column[] => t.fields.map((f) => ({ name: f.name, type: f.type, family: familyOf(f.type) }));

const ROWS = 1200;
export function createSql(t: Table, table = 'data'): string {
  const q = (n: string) => `"${n.replace(/"/g, '""')}"`;
  const random = seeded([...t.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) | 0, 7));
  const value = (c: Cell) => (c === null ? 'NULL' : typeof c === 'string' ? `'${c.replace(/'/g, "''")}'` : String(c));
  const rows = Array.from({ length: ROWS }, (_, i) => `(${t.fields.map((f) => value(f.make(random, i))).join(',')})`);
  return `CREATE TABLE ${table} (${t.fields.map((f) => `${q(f.name)} ${f.type}`).join(', ')});\nINSERT INTO ${table} VALUES ${rows.join(',')};`;
}

// ── Expected plans ───────────────────────────────────────────────────────────

type C = [column: string, op: Op, value?: string | number, value2?: string | number];
interface More {
  any?: boolean;
  sort?: string;
  limit?: number;
}
const criteria = (where: C[]): Criterion[] =>
  where.map(([column, op, value, value2]) => ({
    column, op, value: value === undefined ? '' : String(value), ...(value2 === undefined ? {} : { value2: String(value2) }),
  }));

export function rows(where: C[], more: More = {}): Plan {
  const m = more.sort ? /^(.+) (asc|desc)$/.exec(more.sort)! : undefined;
  return {
    where: criteria(where), match: more.any ? 'any' : 'all', by: [],
    ...(m ? { sort: { column: m[1]!, dir: m[2] as 'asc' | 'desc' } } : {}),
    ...(more.limit ? { limit: more.limit } : {}),
  };
}

/** `calc('sum amount', ['month of order_date'], [...])` */
export function calc(what: string, by: string[] = [], where: C[] = [], more: More = {}): Plan {
  const [fn, ...rest] = what.split(' ');
  const group = (g: string): Group => {
    const m = /^(year|quarter|month|week|day) of (.+)$/.exec(g);
    return m ? { column: m[2]!, grain: m[1] as Grain } : { column: g };
  };
  return {
    where: criteria(where), match: more.any ? 'any' : 'all', by: by.map(group),
    calc: { fn: fn as Fn, ...(rest.length > 0 ? { column: rest.join(' ') } : {}) },
    ...(more.sort ? { sort: { dir: more.sort as 'asc' | 'desc' } } : {}),
    ...(more.limit ? { limit: more.limit } : {}),
  };
}

export const ask = (q: string, tags: Tag | Tag[], ...want: (Plan | 'cannot')[]): Case => ({ q, tags: Array.isArray(tags) ? tags : [tags], want });
