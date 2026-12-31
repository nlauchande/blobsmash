/** Why two totals differ, from what each group of a reconciliation adds to the gap. */
import type { Side } from './sql';

/** Less than half a cent is rounding, not a difference. */
const NOTHING = 0.005;

export interface GapPart {
  group: string;
  /** A minus B. */
  amount: number;
}

export interface Gap {
  /** The file with the lower total, or undefined when the totals agree. */
  lower?: Side;
  /** The size of the gap, never negative. */
  amount: number;
  /** The group that pulls furthest in the gap's own direction. */
  cause?: string;
  /** The groups that are not zero, largest first. They add up to A minus B. */
  parts: GapPart[];
}

export function explainGap(o: { a: number; b: number; parts: Record<string, number> }): Gap {
  const gap = o.a - o.b;
  const parts = Object.entries(o.parts)
    .map(([group, amount]) => ({ group, amount }))
    .filter((p) => Math.abs(p.amount) > NOTHING)
    .sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount));
  if (Math.abs(gap) <= NOTHING) return { amount: 0, parts };
  return {
    lower: gap < 0 ? 'a' : 'b',
    amount: Math.abs(gap),
    cause: parts.find((p) => Math.sign(p.amount) === Math.sign(gap))?.group,
    parts,
  };
}
