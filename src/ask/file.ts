/** The open file, as the question needs to see it. Everything goes through the Filter rows engine's public methods. */
import type { Engine } from '../filter/engine';
import { quoteIdent, quoteText, type Column } from '../filter/query';
import type { ValuesOf } from './link';
import { planSql, type Plan } from './plan';
import type { AskColumn } from './wire';

/** Above this many different values, a column is looked up word by word instead of compared in full. */
const MANY = 20_000;
/** A short file can have a different value in every row by chance. */
const ENOUGH_ROWS = 50;

/** Text columns' values, read once per file. */
export function valuesFrom(engine: Pick<Engine, 'rows'>): ValuesOf {
  const seen = new Map<string, Promise<string[]>>();
  return async (column, words) => {
    const v = `CAST(${quoteIdent(column)} AS VARCHAR)`;
    const read = (sql: string) => engine.rows(sql).then((rows) => rows.map((r) => String(r.v)));
    let all = seen.get(column);
    if (!all) {
      all = read(`SELECT DISTINCT ${v} AS v FROM data WHERE ${quoteIdent(column)} IS NOT NULL LIMIT ${MANY + 1}`);
      seen.set(column, all);
    }
    const values = await all;
    if (values.length <= MANY) return { values, all: true };
    if (words.length === 0) return { values: [], all: false };
    const list = words.map((w) => `lower(${quoteText(w)})`).join(', ');
    return { values: await read(`SELECT DISTINCT ${v} AS v FROM data WHERE lower(${v}) IN (${list}) LIMIT ${MANY}`), all: false };
  };
}

/** Marks columns where every row differs, such as an order number, going by the first rows. */
export async function markUnique(engine: Pick<Engine, 'rows'>, columns: Column[], total: number): Promise<AskColumn[]> {
  if (total < ENOUGH_ROWS) return columns;
  const checks = columns.map((c, i) => `count(DISTINCT ${quoteIdent(c.name)}) = count(*) AS c${i}`);
  const [row] = await engine.rows(`SELECT ${checks.join(', ')} FROM (SELECT * FROM data LIMIT 10000)`);
  return columns.map((c, i) => ({ ...c, unique: row?.[`c${i}`] === true }));
}

export const ANSWER = 'ask_answer';

/** Works out the answer and keeps it as `ask_answer`. Returns how many rows it has. */
export async function answer(engine: Pick<Engine, 'rows'>, plan: Plan, columns: Column[]): Promise<number> {
  const sql = planSql(plan, columns);
  // A list of rows can be as big as the file, so it is a view on it; a worked-out answer is small.
  await engine.rows(`DROP VIEW IF EXISTS ${ANSWER}`).catch(() => {});
  await engine.rows(`DROP TABLE IF EXISTS ${ANSWER}`).catch(() => {});
  await engine.rows(`CREATE ${plan.calc ? 'TABLE' : 'VIEW'} ${ANSWER} AS ${sql}`);
  const [n] = await engine.rows(`SELECT count(*) AS n FROM ${ANSWER}`);
  return Number(n?.n);
}
