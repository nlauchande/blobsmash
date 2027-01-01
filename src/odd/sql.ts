/** The file's rows with their place in the list and the reason added. Pure; names are quoted. */
import { quoteIdent } from '../filter/query';
import { freeName } from '../learn/sql';

/** `marks` has one row per row of `from`, in its order: `rank` and `why`. `columns` are the names already taken. */
export function markedSql(from: string, marks: string, to: string, columns: string[]): string {
  const [rank, why] = ['odd: rank', 'odd: why'].map((name) => quoteIdent(freeName(name, columns)));
  return `CREATE OR REPLACE VIEW ${to} AS SELECT f.*, CAST(m.rank AS BIGINT) AS ${rank}, NULLIF(CAST(m.why AS VARCHAR), '') AS ${why} FROM ${from} f POSITIONAL JOIN ${marks} m`;
}

/** Only the first rows of the list, oddest first. */
export function listedSql(from: string, to: string, columns: string[], rows: number): string {
  const rank = quoteIdent(freeName('odd: rank', columns));
  return `CREATE OR REPLACE TABLE ${to} AS SELECT * FROM ${from} WHERE ${rank} <= ${rows} ORDER BY ${rank}`;
}
