// Made-up data, always the same for the same seed. Nothing here is real.
export interface Rng {
  (): number;
  gauss(): number;
  pick<T>(xs: readonly T[]): T;
}
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  next.gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  next.pick = (xs) => xs[Math.floor(next() * xs.length)]!;
  return next;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const iso = (y: number, m: number, d = 1) => {
  const date = new Date(Date.UTC(y, m, d));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};
export const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\n') + '\n';

/** Splits an amount over a few rows on different days of a month. */
export function sprinkle(r: Rng, y: number, m: number, amount: number, count: number): [string, number][] {
  const parts = Array.from({ length: count }, () => 0.5 + r());
  const sum = parts.reduce((a, b) => a + b, 0);
  const days = daysIn(y, m);
  return parts.map((p, i) => [iso(y, m, 1 + Math.floor(((i + r() * 0.8) / count) * days)), Math.round((amount * p * 100) / sum) / 100]);
}

export interface Planted {
  name: string;
  /** What was planted, in words. */
  what: string;
  /** The kind of story that is right, or 'none'. */
  kind: string;
  /** Words that must be in the film: the group or the period the story is about. */
  says?: RegExp;
  make: (seed: number) => string;
}
