/**
 * Which columns to match two files on, guessed from their names and types.
 * The page pre-fills the best pair and shows how many rows it pairs up, so a
 * wrong guess is visible and easy to change.
 */
import type { KeyPair } from './sql';

export interface NamedColumn {
  name: string;
  type: string;
}

/** Lower case, with spaces, `_`, `-` and `.` removed: "Invoice No" → "invoiceno". */
const squash = (name: string) => name.toLowerCase().replace(/[\s_\-.]+/g, '');

/** "customer_id", "CustomerID", "customer id" → "customer"; other names → undefined. */
const idStem = (name: string) => /^(.+?)[\s_\-.]*id$/i.exec(name.trim())?.[1]?.toLowerCase().replace(/[\s_\-.]+/g, '');

const isEmail = (name: string) => /e-?mail/i.test(name);
/** Names that usually hold an identifier: "reference", "Invoice No", "account_code". */
const isKeyLike = (name: string) =>
  /(^|[\s_\-.])(id|ref|reference|invoice|inv|no|nr|number|num|code|key|account|sku)([\s_\-.]|$)/i.test(name) || /^(ref|id)/i.test(name);
const isNumeric = (type: string) => /INT|DOUBLE|FLOAT|DECIMAL|REAL|NUMERIC/i.test(type);
const isText = (type: string) => /VARCHAR|TEXT|STRING/i.test(type);
const sameFamily = (x: string, y: string) => (isNumeric(x) && isNumeric(y)) || (isText(x) && isText(y)) || x === y;

/** How likely a pair is the key, 0 meaning not at all. */
function score(a: NamedColumn, b: NamedColumn): number {
  const [sa, sb] = [squash(a.name), squash(b.name)];
  if (sa === sb) return /id$|no$|number$|code$|ref|key|email/.test(sa) ? 100 : 80;
  if (isEmail(a.name) && isEmail(b.name)) return 90;
  const [stemA, stemB] = [idStem(a.name), idStem(b.name)];
  if (sb === 'id' && stemA) return 85;
  if (sa === 'id' && stemB) return 85;
  if (stemA && stemB && (stemA.includes(stemB) || stemB.includes(stemA))) return 75;
  if (isKeyLike(a.name) && isKeyLike(b.name) && sameFamily(a.type, b.type)) return 40;
  return 0;
}

/** Key pairs, most likely first. Only pairs whose names point at a shared key; none if nothing does. */
export function suggestKeys(columnsA: NamedColumn[], columnsB: NamedColumn[]): KeyPair[] {
  const pairs: { pair: KeyPair; score: number; order: number }[] = [];
  columnsA.forEach((a, i) =>
    columnsB.forEach((b, j) => {
      const s = score(a, b);
      if (s > 0) pairs.push({ pair: { a: a.name, b: b.name }, score: s + (sameFamily(a.type, b.type) ? 5 : 0), order: i * 1000 + j });
    }),
  );
  return pairs.sort((x, y) => y.score - x.score || x.order - y.order).map((p) => p.pair);
}
