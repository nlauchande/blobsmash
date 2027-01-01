/** Why a row is odd, in words. Apart from the finding, so nothing here needs the trees. */
import type { Reading } from '../learn/sql';

export interface Reason {
  column: string;
  value: string | number;
  /** What rows like it hold. */
  usual: string | number;
}

export const because = ({ column, value, usual }: Reason, format: (value: number) => string): string =>
  typeof value === 'number'
    ? `“${column}” is ${format(value)}. Rows like this are usually around ${format(usual as number)}.`
    : `“${column}” is “${value}”. Rows like this usually say “${usual}”.`;

/** A year such as 1995 gets no comma; 12,500 does. */
const readable = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6, useGrouping: Math.abs(value) >= 10_000 });

/** The reason as the page and the downloads say it: the real value in full, and the usual one rounded. */
export function inWords(reason: Reason, reading: Reading): string {
  const { value, usual } = reason;
  if (typeof value !== 'number' || typeof usual !== 'number') return because(reason, String);
  if (reading === 'time') {
    return because(reason, (seconds) => new Date(Math.round(Math.min(Math.max(seconds, 0), 86_399)) * 1000).toISOString().slice(11, 16));
  }
  const rounded = Number(usual.toPrecision(4));
  return because({ ...reason, usual: Number.isInteger(value) && Math.abs(rounded) >= 10 ? Math.round(rounded) : rounded }, readable);
}
