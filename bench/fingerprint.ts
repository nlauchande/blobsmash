/**
 * The reference checks an answer by summing its value columns, which says nothing
 * about whether each value sits on the right key. A fingerprint does: every value
 * column is also summed weighted by every key ("id042" counts as 42). Column names
 * differ between engines, so columns go by position. Runs once, outside the timings.
 */

/** Per groupby question: how many key columns come first, and how many columns there are. */
const GROUPBY = [
  [1, 2],
  [2, 3],
  [1, 3],
  [1, 4],
  [1, 4],
  [2, 4],
  [1, 2],
  [1, 2],
  [2, 3],
  [6, 8],
] as const;
/** Per join question: how many columns there are. */
const JOIN = [9, 11, 11, 11, 13] as const;

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

function sql(columns: number, keys: number[], values: number[]): string {
  const sums = keys.flatMap((k) =>
    values.map((v) => `sum((ltrim(CAST(c${k} AS VARCHAR), 'id')::BIGINT % 97 + 1)::DOUBLE * c${v}::DOUBLE)`),
  );
  const names = range(0, columns).map((c) => `c${c}`);
  return `SELECT ${sums.map((s, i) => `${s} AS s${i}`).join(', ')} FROM ans AS t(${names.join(', ')})`;
}

export function fingerprintQueries(task: 'groupby' | 'join'): string[] {
  if (task === 'groupby') return GROUPBY.map(([keys, all]) => sql(all, range(0, keys), range(keys, all)));
  // x comes first (id1 to id6, v1), then the other table's columns, ending in v2.
  return JOIN.map((all) => sql(all, [0, 1, 2, 7], [6, all - 1]));
}
