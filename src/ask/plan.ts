/**
 * A question once it has been understood: a small, typed plan. The person can
 * read and change every part of it, and only our own code turns it into SQL.
 * Filters are the ones Find rows uses (src/filter/query.ts). Pure and DOM-free.
 */
import { FAMILY_LABEL, NO_VALUE, OPS, problemWith, quoteIdent, whereSql, type Column, type Criterion, type Match } from '../filter/query';

export type Fn = 'count' | 'unique' | 'sum' | 'avg' | 'min' | 'max';
export type Grain = 'year' | 'quarter' | 'month' | 'week' | 'day';
export type Dir = 'asc' | 'desc';

export interface Calc {
  fn: Fn;
  /** Missing only for `count`, which counts rows. */
  column?: string;
}

export interface Group {
  column: string;
  /** Dates only: which period to group by. */
  grain?: Grain;
}

export interface Plan {
  where: Criterion[];
  match: Match;
  /** Missing: list the matching rows. */
  calc?: Calc;
  by: Group[];
  /** `column` is for lists of rows; with a calculation, its result is what is sorted. */
  sort?: { column?: string; dir: Dir };
  limit?: number;
}

export const FN_LABEL: Record<Fn, string> = {
  count: 'Number of rows',
  unique: 'Number of different',
  sum: 'Total of',
  avg: 'Average of',
  min: 'Smallest',
  max: 'Largest',
};

export const GRAINS: Grain[] = ['year', 'quarter', 'month', 'week', 'day'];
export const MAX_GROUPS = 2;
export const MAX_LIMIT = 1_000_000;

/** Whether a calculation makes sense on a column. */
export function canCalc(fn: Fn, column: Column | undefined): boolean {
  if (fn === 'count') return column === undefined;
  if (!column) return false;
  if (fn === 'unique') return true;
  return column.family === 'number' || ((fn === 'min' || fn === 'max') && column.family === 'date');
}

/** Everything wrong with a plan. Whatever wrote it, a plan with problems never becomes SQL. */
export function planProblems(plan: Plan, columns: Column[]): string[] {
  const named = (name: string | undefined) => columns.find((c) => c.name === name);
  const problems: string[] = [];
  for (const c of plan.where) {
    const column = named(c.column);
    if (!column) problems.push(`There is no column “${c.column}”.`);
    // `gte` works on dates too, but the pickers don't offer it, so nobody could see or change it.
    else if (!OPS[column.family].some((o) => o.op === c.op)) {
      problems.push(`“${c.op}” doesn’t work on ${column.name} (${FAMILY_LABEL[column.family]}).`);
    } else {
      const why = problemWith(c, column);
      if (why) problems.push(`${column.name}: ${why}.`);
      else if (c.op === 'in' && !c.value.split(',').some((v) => v.trim())) problems.push(`${column.name}: Type a value.`);
    }
  }
  if (plan.calc && !canCalc(plan.calc.fn, named(plan.calc.column))) {
    problems.push(
      plan.calc.column && !named(plan.calc.column)
        ? `There is no column “${plan.calc.column}”.`
        : `“${FN_LABEL[plan.calc.fn]}” doesn’t work on ${plan.calc.column ?? 'nothing'}.`,
    );
  }
  if (plan.by.length > MAX_GROUPS) problems.push(`Group by at most ${MAX_GROUPS} columns.`);
  if (plan.by.length > 0 && !plan.calc) problems.push('Grouping needs something to work out.');
  for (const g of plan.by) {
    const column = named(g.column);
    if (!column) problems.push(`There is no column “${g.column}”.`);
    else if (g.grain && (column.family !== 'date' || !GRAINS.includes(g.grain))) problems.push(`${column.name} can’t be grouped by ${g.grain}.`);
  }
  if (new Set(plan.by.map((g) => `${g.column}\u0000${g.grain ?? ''}`)).size < plan.by.length) problems.push('The same group is there twice.');
  if (plan.sort && !plan.calc && !named(plan.sort.column)) problems.push('Pick a column to sort by.');
  if (plan.limit !== undefined && !(Number.isInteger(plan.limit) && plan.limit > 0 && plan.limit <= MAX_LIMIT)) {
    problems.push('“Only the first” needs a whole number above zero.');
  }
  return problems;
}

/** What the result's calculated column is called. */
export function calcName(calc: Calc): string {
  switch (calc.fn) {
    case 'count':
      return 'rows';
    case 'unique':
      return `different ${calc.column}`;
    case 'sum':
      return `total ${calc.column}`;
    case 'avg':
      return `average ${calc.column}`;
    case 'min':
      return `smallest ${calc.column}`;
    case 'max':
      return `largest ${calc.column}`;
  }
}

export const groupName = (g: Group) => (g.grain && g.grain !== 'day' ? `${g.column} (${g.grain})` : g.column);

function calcSql({ fn, column }: Calc): string {
  const col = column === undefined ? '' : quoteIdent(column);
  switch (fn) {
    case 'count':
      return 'count(*)';
    case 'unique':
      return `count(DISTINCT ${col})`;
    default:
      return `${fn}(${col})`;
  }
}

function groupSql({ column, grain }: Group): string {
  const col = quoteIdent(column);
  switch (grain) {
    case undefined:
      return col;
    case 'year':
      return `strftime(${col}, '%Y')`;
    case 'month':
      return `strftime(${col}, '%Y-%m')`;
    case 'quarter':
      return `(year(${col}) || '-Q' || quarter(${col}))`;
    case 'week':
    case 'day':
      return `CAST(date_trunc('${grain}', ${col}) AS DATE)`;
  }
}

/** A name that no other result column has. */
function unique(name: string, taken: Set<string>): string {
  let out = name;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${name} ${n}`;
  taken.add(out.toLowerCase());
  return out;
}

/**
 * The SELECT for a plan over `table`. Throws if the plan has problems, so an
 * unknown column or operation can never reach the engine.
 */
export function planSql(plan: Plan, columns: Column[], table = 'data'): string {
  const problems = planProblems(plan, columns);
  if (problems.length > 0) throw new Error(problems.join(' '));
  const where = whereSql(plan.where, columns, plan.match);
  const lines: string[] = [];
  const filter = where ? `\nWHERE ${where}` : '';
  const limit = plan.limit === undefined ? '' : `\nLIMIT ${plan.limit}`;
  if (!plan.calc) {
    lines.push(`SELECT *\nFROM ${table}${filter}`);
    if (plan.sort) lines.push(`ORDER BY ${quoteIdent(plan.sort.column!)} ${plan.sort.dir.toUpperCase()} NULLS LAST`);
    return lines.join('\n') + limit;
  }
  const taken = new Set<string>();
  const groups = plan.by.map((g) => `${groupSql(g)} AS ${quoteIdent(unique(groupName(g), taken))}`);
  const select = [...groups, `${calcSql(plan.calc)} AS ${quoteIdent(unique(calcName(plan.calc), taken))}`];
  lines.push(`SELECT ${select.join(', ')}\nFROM ${table}${filter}`);
  if (groups.length > 0) {
    const positions = groups.map((_, i) => i + 1);
    lines.push(`GROUP BY ${positions.join(', ')}`);
    // Periods read best in time order; anything else, biggest first. Ties always come out the same way.
    const byTime = !plan.sort && plan.by.some((g) => g.grain);
    const dir = (plan.sort?.dir ?? 'desc').toUpperCase();
    lines.push(`ORDER BY ${[...(byTime ? [] : [`${groups.length + 1} ${dir} NULLS LAST`]), ...positions].join(', ')}`);
  }
  return lines.join('\n') + (groups.length > 0 ? limit : '');
}

const list = (items: string[], last: string) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;

/** The plan as one plain sentence, so a wrong reading is easy to spot. */
export function describePlan(plan: Plan, columns: Column[]): string {
  const family = (name: string) => columns.find((c) => c.name === name)?.family ?? 'text';
  const opLabel = (c: Criterion) => OPS[family(c.column)].find((o) => o.op === c.op)?.label ?? c.op;
  const conditions = plan.where.map((c) => {
    const value = NO_VALUE.has(c.op)
      ? ''
      : c.op === 'between'
        ? ` ${c.value} and ${c.value2}`
        : c.op === 'in'
          ? ` ${list(c.value.split(',').map((v) => v.trim()).filter(Boolean), 'or')}`
          : ` ${c.value}`;
    return `${c.column} ${opLabel(c)}${value}`;
  });
  const where = conditions.length > 0 ? ` where ${list(conditions, plan.match === 'all' ? 'and' : 'or')}` : '';
  const { calc } = plan;
  if (!calc) {
    const sort = plan.sort ? `, sorted by ${plan.sort.column}, ${plan.sort.dir === 'desc' ? 'highest' : 'lowest'} first` : '';
    return `${plan.limit ? `The first ${plan.limit.toLocaleString('en')} rows` : 'All the rows'}${where}${sort}.`;
  }
  const what = calc.fn === 'count' ? 'The number of rows' : `The ${FN_LABEL[calc.fn].toLowerCase().replace(/^smallest$/, 'smallest value of').replace(/^largest$/, 'largest value of')} ${calc.column}`;
  const by = plan.by.length > 0 ? ` for each ${list(plan.by.map((g) => (g.grain ? `${g.grain} of ${g.column}` : g.column)), 'and')}` : '';
  const dir = plan.by.length > 0 && plan.sort ? `, ${plan.sort.dir === 'desc' ? 'highest' : 'lowest'} first` : '';
  const top = plan.by.length > 0 && plan.limit ? `, only the first ${plan.limit.toLocaleString('en')}` : '';
  return `${what}${by}${where}${dir}${top}.`;
}
