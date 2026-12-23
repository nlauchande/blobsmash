/**
 * How files might join. Every column that could be a key is boiled down to a small sketch of its
 * values, every pair of sketches is compared, and the pairs that overlap are judged: is the
 * overlap more than chance would give, and do the names and files agree? Pure: no SQL is run here.
 */
import { keyExpr } from '../match/sql';
import type { Kind } from './kinds';
import { thingOfFile, thingsIn } from './subject';

/** Distinct key values kept per column: the ones with the smallest hashes, so two sketches are comparable. */
export const SKETCH = 2000;

export interface KeyColumn {
  file: number;
  path: string;
  column: number;
  name: string;
  kind: Kind;
  /** Rows with a value, and different values among them. */
  filled: number;
  distinct: number;
  /** Rows of this file that are exact copies of an earlier one; they don't count against uniqueness. */
  copies: number;
  /** Different values that are whole numbers, and their range. */
  ints: number;
  min: number;
  max: number;
  /** Smallest hashes of its values, sorted. */
  sketch: number[];
}

export type JoinType = 'one-to-one' | 'one-to-many' | 'many-to-many';

export interface JoinIdea {
  /** The side with one row per key (either, when both or neither do). */
  a: KeyColumn;
  b: KeyColumn;
  type: JoinType;
  strength: 'strong' | 'likely' | 'worth a look';
  link: Link;
  /** Share of the smaller side's different values found on the other side, and what chance would give. */
  overlap: number;
  chance: number;
  score: number;
}

export type Link = 'same' | 'differ' | 'unknown';

const KEY_KINDS: Kind[] = ['id', 'email', 'phone', 'category', 'country', 'name', 'text', 'number'];

export const canBeKey = (kind: Kind, distinct: number) => KEY_KINDS.includes(kind) && distinct >= 2;

/** One row describing a key column: rows, different values, whole-number range and sketch. */
export function sketchSql(table: string, column: number): string {
  const key = keyExpr('a', `c${column}`, true);
  return (
    `WITH k AS (SELECT ${key} AS k, count(*) AS n FROM ${table} a GROUP BY 1 HAVING k IS NOT NULL), ` +
    `i AS (SELECT TRY_CAST(k AS BIGINT) AS v FROM k WHERE regexp_full_match(k, '[0-9]{1,15}')) ` +
    `SELECT (SELECT count(*) FROM k)::BIGINT AS distinct_keys, (SELECT coalesce(sum(n), 0) FROM k)::BIGINT AS filled, ` +
    `(SELECT count(*) FROM i)::BIGINT AS ints, (SELECT coalesce(min(v), 0) FROM i)::BIGINT AS lo, (SELECT coalesce(max(v), 0) FROM i)::BIGINT AS hi, ` +
    `(SELECT string_agg(h, ',') FROM (SELECT (hash(k) >> 12)::VARCHAR AS h FROM k ORDER BY hash(k) >> 12 LIMIT ${SKETCH})) AS sketch`
  );
}

/** One row per value, give or take a few copied rows and slips. */
export const isUnique = (c: Pick<KeyColumn, 'distinct' | 'filled' | 'copies'>) => c.distinct >= 0.99 * (c.filled - c.copies) && c.distinct >= 0.75 * c.filled;

/** Different values two columns share, estimated from their sketches (exact up to SKETCH values each). */
export function shared(a: KeyColumn, b: KeyColumn): number {
  const lastA = a.distinct > a.sketch.length ? a.sketch.at(-1)! : Infinity;
  const lastB = b.distinct > b.sketch.length ? b.sketch.at(-1)! : Infinity;
  const limit = Math.min(lastA, lastB);
  const inB = new Set(b.sketch);
  let common = 0;
  let seen = 0;
  for (const h of a.sketch) {
    if (h > limit) break;
    seen++;
    if (inB.has(h)) common++;
  }
  return seen ? (common / seen) * a.distinct : 0;
}

/** Do the names point at the same thing? A bare "id" or "code" stands for what its file lists. */
export function linkOf(a: KeyColumn, b: KeyColumn): Link {
  const things = (c: KeyColumn) => {
    const own = thingsIn(c.name);
    const file = thingOfFile(c.path);
    return { own: own.length ? own : file ? [file] : [], file };
  };
  const [x, y] = [things(a), things(b)];
  if (!x.own.length || !y.own.length) return 'unknown';
  const alike = (p: string, q: string) => p === q || (Math.min(p.length, q.length) >= 3 && (p.startsWith(q) || q.startsWith(p)));
  // The last thing named is what the column identifies: "customer order no" is about an order.
  if (alike(x.own.at(-1)!, y.own.at(-1)!)) return 'same';
  if (isUnique(a) && x.file && alike(x.file, y.own.at(-1)!)) return 'same';
  if (isUnique(b) && y.file && alike(y.file, x.own.at(-1)!)) return 'same';
  return 'differ';
}

const isInts = (c: KeyColumn) => c.ints >= 0.95 * c.distinct;

/** The share of `child`'s values that would land on one of `parent`'s if both were just numbers in their ranges. */
export function chanceOf(parent: KeyColumn, child: KeyColumn): number {
  if (!isInts(parent) || !isInts(child)) return 0;
  const inside = (Math.min(parent.max, child.max) - Math.max(parent.min, child.min) + 1) / (child.max - child.min + 1);
  const density = parent.ints / (parent.max - parent.min + 1);
  return Math.max(0, Math.min(1, inside)) * Math.min(1, density);
}

const WORDS: Kind[] = ['category', 'country', 'name', 'text'];

export function judgePair(p: KeyColumn, q: KeyColumn): JoinIdea | undefined {
  if (p.file === q.file) return undefined;
  const [pu, qu] = [isUnique(p), isUnique(q)];
  let [a, b] = pu && !qu ? [p, q] : qu && !pu ? [q, p] : p.distinct >= q.distinct ? [p, q] : [q, p];
  const type: JoinType = pu && qu ? 'one-to-one' : pu || qu ? 'one-to-many' : 'many-to-many';
  const common = shared(b, a);
  if (common < 2 && !(common >= 1 && a.distinct <= 2)) return undefined;
  const link = linkOf(a, b);
  const words = WORDS.includes(a.kind) || WORDS.includes(b.kind);
  const small = type === 'one-to-many' ? b.distinct : Math.min(a.distinct, b.distinct);
  const overlap = Math.min(1, common / small);
  const chance = chanceOf(a, b);
  const lift = overlap - chance;
  if ((a.kind === 'number' || b.kind === 'number') && (link !== 'same' || type === 'many-to-many' || (a.kind !== 'id' && b.kind !== 'id'))) return undefined;

  if (words) {
    // Words repeat across files for no reason ("Cape Town", "Active"), so a list of them must be complete and named alike.
    if (type === 'many-to-many' || link !== 'same' || overlap < 0.8) return undefined;
    if ((a.kind === 'name') !== (b.kind === 'name') && a.kind !== 'id' && b.kind !== 'id') return undefined;
  } else if (a.kind === 'email' || a.kind === 'phone') {
    if (a.kind !== b.kind || overlap < 0.15) return undefined;
  } else if (link === 'same') {
    if (overlap < 0.1) return undefined;
  } else if (lift < (link === 'differ' ? 0.8 : 0.5) || common < 5) return undefined;
  if (type === 'many-to-many' && (link !== 'same' || (lift < 0.5 && isInts(a)) || overlap < 0.5)) return undefined;
  // Two files that each number their own rows 1, 2, 3… agree by accident unless the names say otherwise.
  if (type === 'one-to-one' && chance > 0.5 && link !== 'same') return undefined;

  const score = overlap + (link === 'same' ? 1 : link === 'differ' ? -0.3 : 0) + Math.max(0, lift) + (type === 'many-to-many' ? -1 : 0) + (thingOfFile(a.path) === thingsIn(b.name).at(-1) ? 0.5 : 0);
  const strength = type === 'many-to-many' ? 'worth a look' : link === 'same' && overlap >= 0.8 ? (chance > 0.5 ? 'likely' : 'strong') : overlap >= 0.8 && lift > 0.7 ? 'likely' : 'worth a look';
  return { a, b, type, strength, link, overlap, chance, score };
}

/** Every join worth suggesting, best first. */
export function findJoins(columns: KeyColumn[]): JoinIdea[] {
  const ideas: JoinIdea[] = [];
  columns.forEach((p, i) => {
    for (const q of columns.slice(i + 1)) {
      const idea = judgePair(p, q);
      if (idea) ideas.push(idea);
    }
  });
  ideas.sort((x, y) => y.score - x.score);
  const kept: JoinIdea[] = [];
  for (const idea of ideas) {
    const { a, b, type } = idea;
    const pair = kept.filter((k) => new Set([k.a.file, k.b.file, a.file, b.file]).size === 2);
    // The same two files under a second key say nothing new, unless another column points at the same list
    // (a billing and a shipping customer).
    if (pair.length && !(type === 'one-to-many' && pair.every((k) => k.type === 'one-to-many' && k.a === a && k.b.name !== b.name && idea.link === 'same'))) continue;
    // A column points at one list: the best one.
    if (type === 'one-to-many' && kept.some((k) => k.type !== 'many-to-many' && k.b === b)) continue;
    if (type === 'many-to-many') {
      const listOf = (c: KeyColumn) => kept.filter((k) => k.type !== 'many-to-many' && k.b === c).map((k) => k.a);
      const lists = listOf(a);
      if (listOf(b).some((x) => lists.includes(x)) || lists.length || listOf(b).length) continue;
    }
    kept.push(idea);
  }
  return kept;
}
