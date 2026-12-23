/**
 * Matches the values in a plan to what the file really holds: "lisbn" to
 * "Lisbon", "cancelled orders" to a status of "Canceled". This is ordinary
 * code looking at the file on the person's own machine; the model takes no
 * part and learns nothing from it. Every change is reported, so the page can
 * say what it did. DOM-free.
 */
import type { Column, Criterion } from '../filter/query';
import type { Plan } from './plan';

/** Every different value of a text column, or undefined when there are too many to compare. */
export type ValuesOf = (column: string) => Promise<string[] | undefined>;

export interface Linked {
  plan: Plan;
  /** Plain sentences, one per change or value that isn't there. */
  notes: string[];
}

/** Lower case, accents and punctuation dropped: "São-Paulo" and "sao paulo" are the same. */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Rough singular of each word, so "refunds" finds "Refund". */
const stem = (s: string) =>
  plain(s)
    .split(' ')
    .map((w) => (w.length > 3 ? w.replace(/ies$/, 'y').replace(/(?<=[sxz]|ch|sh)es$/, '').replace(/(?<!s)s$/, '') : w))
    .join('');

/** Edits (a wrong, missing, extra or swapped letter) between two words, giving up after `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, before[j - 2]! + 1);
      row.push(best);
    }
    if (Math.min(...row) > max) return max + 1;
    [before, last] = [last, row];
  }
  return last[b.length]!;
}

type How = 'same' | 'alike' | 'close';

/** The one value that fits best: the same, the same but for form, or a likely slip. */
export function findValue(typed: string, values: string[]): { value: string; how: How } | undefined {
  const lower = typed.trim().toLowerCase();
  const same = values.find((v) => v.toLowerCase() === lower);
  if (same !== undefined) return { value: same, how: 'same' };
  const key = stem(typed);
  if (!key) return undefined;
  const alike = values.filter((v) => stem(v) === key);
  if (alike.length > 0) return alike.length === 1 ? { value: alike[0]!, how: 'alike' } : undefined;
  // Short words are too easily something else: "north" and "south" differ by two letters.
  const max = key.length < 4 ? 0 : key.length < 8 ? 1 : 2;
  if (max === 0) return undefined;
  let best = max + 1;
  let found: string[] = [];
  for (const v of values) {
    const d = distance(key, stem(v), max);
    if (d < best) [best, found] = [d, [v]];
    else if (d === best && d <= max) found.push(v);
  }
  return found.length === 1 ? { value: found[0]!, how: 'close' } : undefined;
}

const contains = (typed: string, values: string[]) => values.some((v) => v.toLowerCase().includes(typed.trim().toLowerCase()));

export async function linkValues(plan: Plan, columns: Column[], valuesOf: ValuesOf): Promise<Linked> {
  const notes: string[] = [];
  const text = columns.filter((c) => c.family === 'text').map((c) => c.name);

  const linkOne = async (c: Criterion): Promise<Criterion> => {
    if (!text.includes(c.column) || !['eq', 'neq', 'in', 'contains', 'not_contains', 'starts'].includes(c.op)) return c;
    const own = await valuesOf(c.column);
    if (!own) return c;
    const partial = c.op === 'contains' || c.op === 'not_contains' || c.op === 'starts';
    if (partial && contains(c.value, own)) return c;
    const typed = c.op === 'in' ? c.value.split(',').map((v) => v.trim()).filter(Boolean) : [c.value];

    const fit = typed.map((t) => findValue(t, own));
    if (fit.every((f) => f)) {
      if (partial) return c;
      const values = fit.map((f) => f!.value);
      typed.forEach((t, i) => {
        if (fit[i]!.how !== 'same') notes.push(`Read “${t}” as “${values[i]}”, which is in ${c.column}.`);
      });
      // A comma separates values in "is one of", so a value holding one can't go there.
      return c.op === 'in' && values.some((v) => v.includes(',')) ? c : { ...c, value: values.join(', ') };
    }

    // Not in that column: the same words may be in another one.
    if (!fit.some((f) => f)) {
      const homes: { column: string; values: string[]; close: boolean }[] = [];
      for (const column of text) {
        if (column === c.column) continue;
        const values = await valuesOf(column);
        const there = values && typed.map((t) => findValue(t, values));
        if (there?.every((f) => f)) homes.push({ column, values: there.map((f) => f!.value), close: there.some((f) => f!.how === 'close') });
      }
      const sure = homes.filter((h) => !h.close);
      const home = sure.length > 0 ? (sure.length === 1 ? sure[0] : undefined) : homes.length === 1 && !contains(typed[0]!, own) ? homes[0] : undefined;
      if (home && !home.values.some((v) => c.op === 'in' && v.includes(','))) {
        notes.push(`“${typed.join('”, “')}” isn’t in ${c.column}, so I looked in ${home.column}.`);
        const op = partial ? (c.op === 'not_contains' ? 'neq' : 'eq') : c.op;
        return { ...c, op, column: home.column, value: home.values.join(', ') };
      }
      // Part of longer values, as "laptop" in "Laptop Pro 15".
      if (typed.length === 1 && (c.op === 'eq' || c.op === 'neq') && contains(typed[0]!, own)) {
        notes.push(`No ${c.column} is exactly “${typed[0]}”, so I looked for ones that contain it.`);
        return { ...c, op: c.op === 'eq' ? 'contains' : 'not_contains' };
      }
    }
    const missing = typed.filter((_, i) => !fit[i]);
    notes.push(`No row has “${missing.join('” or “')}” in ${c.column}.`);
    return c;
  };

  const where: Criterion[] = [];
  for (const c of plan.where) where.push(await linkOne(c));
  return { plan: { ...plan, where }, notes };
}
