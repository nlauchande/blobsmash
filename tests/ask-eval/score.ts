/** Runs plans on the made-up tables in DuckDB and compares what comes back. */
import type { Plan } from '../../src/ask/plan';
import { planSql } from '../../src/ask/plan';
import type { Column, Criterion } from '../../src/filter/query';
import { openDb, type Db } from '../acceptance/0007-match-two-files/duck';
import { columnsOf, createSql, type Table } from './dsl';

export interface Bench {
  columns: Column[];
  answer(plan: Plan): unknown[][];
  values(column: string): string[];
  unique(column: string): boolean;
}

let db: Promise<Db> | undefined;

export async function openTable(table: Table): Promise<Bench> {
  const d = await (db ??= openDb());
  const name = `t_${table.id.replace(/\W/g, '_')}`;
  d.run(createSql(table, name));
  const columns = columnsOf(table);
  const ident = (column: string) => `"${column.replace(/"/g, '""')}"`;
  const distinct = new Map<string, string[]>();
  return {
    columns,
    answer: (plan) => d.rows(planSql(plan, columns, name)).map((r) => Object.values(r).map((v) => (v instanceof Date ? v.toISOString() : v))),
    values: (column) => {
      if (!distinct.has(column)) {
        distinct.set(column, d.rows(`SELECT DISTINCT ${ident(column)} AS v FROM ${name} WHERE v IS NOT NULL ORDER BY 1`).map((r) => String(r.v)));
      }
      return distinct.get(column)!;
    },
    unique: (column) => d.rows(`SELECT count(DISTINCT ${ident(column)}) = count(*) AS u FROM ${name}`)[0]!.u === true,
  };
}

const round = (v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v);
const key = (rows: unknown[][]) => rows.map((r) => JSON.stringify(r.map(round)));

/** The same rows, and in the same order when the question asks for one. */
export function sameRows(got: Plan, want: Plan, bench: Bench): boolean {
  let a: string[];
  let b: string[];
  try {
    [a, b] = [key(bench.answer(got)), key(bench.answer(want))];
  } catch {
    return false;
  }
  if (!want.sort) [a, b] = [[...a].sort(), [...b].sort()];
  return a.length === b.length && a.every((r, i) => r === b[i]);
}

/** One spelling per meaning, so only real differences count. */
export function canonical(plan: Plan, columns: Column[]): string {
  const isText = (c: Criterion) => columns.find((x) => x.name === c.column)?.family === 'text';
  const where = plan.where
    .map((c) => {
      const value = isText(c) ? c.value.toLowerCase() : c.value;
      const items = c.op === 'in' ? value.split(',').map((v) => v.trim()).sort().join(',') : value;
      return [c.column, c.op, items, c.value2 ?? ''].join('|');
    })
    .sort();
  const byTime = plan.by.some((g) => g.grain);
  const sort = plan.calc
    ? plan.by.length === 0
      ? ''
      : (plan.sort?.dir ?? (byTime ? 'time' : 'desc'))
    : plan.sort
      ? `${plan.sort.column} ${plan.sort.dir}`
      : '';
  return JSON.stringify([where, where.length > 1 ? plan.match : '', plan.calc ?? 'rows', plan.by, sort, plan.limit ?? '']);
}
