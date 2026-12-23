/**
 * Reading numbers, dates and names out of messy cells. Pure functions.
 */
import type { Grain } from './types';

// ── Words ───────────────────────────────────────────────────────────────────

/** Control characters, and the invisible ones that can reorder or hide text. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffc]/g;

/** Text from the file made safe to show: one line, nothing invisible, not too long. */
export function cleanLabel(raw: string, max = 26): string {
  const text = raw.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : text;
}

/** A column or file name as a person would write it: "total_sales (ZAR)" is "total sales". */
export function prettyName(raw: string, max = 26): string {
  const text = raw
    .replace(UNSAFE, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s*[([][^)\]]*[)\]]\s*$/, '');
  return cleanLabel(text, max) || cleanLabel(raw, max) || 'no name';
}

const MISSING = /^(?:|-+|–|—|\.|\?|n\/?a|#n\/a|null|none|nil|nan|unknown|missing|tbc|#(?:ref|value|div\/0|name|num)[!?]?)$/i;
export const isMissing = (cell: string | undefined): boolean => cell === undefined || MISSING.test(cell.trim());

// ── Numbers ─────────────────────────────────────────────────────────────────

const SYMBOLS: Record<string, string> = { $: '$', '€': '€', '£': '£', '¥': '¥', '₹': '₹', '₦': '₦', R: 'R', US$: '$', MT: 'MT', KSh: 'KSh' };
const ISO = /^(?:ZAR|USD|EUR|GBP|MZN|KES|NGN|JPY|INR|AUD|CAD|CHF|CNY|BWP|NAD|BRL|SEK|NOK|DKK|PLN|MXN|SGD|NZD)$/;
const ISO_SYMBOL: Record<string, string> = { ZAR: 'R', USD: '$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹', NGN: '₦', MZN: 'MT', KES: 'KSh' };

export const currencyOf = (code: string): string | undefined => {
  const up = code.trim().toUpperCase();
  return ISO.test(up) ? (ISO_SYMBOL[up] ?? up) : undefined;
};

export interface ParsedNumber {
  value: number;
  /** "$", "R", "%" and so on; empty for a plain number. */
  unit: string;
}

const NUMBER_SHAPE = /^([^\d.,-]{0,4}?)(-?)(\d[\d.,]*|[.,]\d+)([^\d]{0,4}?)$/;

/** "decimal-comma" when a column writes 1.234,50; decided for the whole column. */
export function usesDecimalComma(cells: string[]): boolean {
  let comma = 0;
  let point = 0;
  for (const cell of cells) {
    const digits = cell.replace(/[^\d.,]/g, '');
    if (/^\d{1,3}(\.\d{3})+,\d+$/.test(digits) || /^\d+,\d{1,2}$/.test(digits) || /^0,\d+$/.test(digits)) comma++;
    else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(digits) || /^\d+\.\d+$/.test(digits)) point++;
    // 1.234.567 can only be thousands.
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(digits)) comma++;
  }
  return comma > point;
}

export function parseNumber(raw: string, decimalComma = false): ParsedNumber | undefined {
  let text = raw.trim().replace(/[\u00a0\u202f\s'’]/g, '').replace(/−/g, '-');
  if (text === '') return undefined;
  if (/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(text)) return Number.isFinite(Number(text)) ? { value: Number(text), unit: '' } : undefined;
  let sign = 1;
  if (/^\(.*\)$/.test(text)) {
    sign = -1;
    text = text.slice(1, -1);
  }
  if (/^[^\d]*-/.test(text) || /\d-$/.test(text)) {
    sign = -sign;
    text = text.replace('-', '');
  }
  text = text.replace(/^\+/, '');
  const match = NUMBER_SHAPE.exec(text);
  if (!match) return undefined;
  const mark = `${match[1]}${match[4]}`;
  let unit = '';
  if (mark !== '') {
    const known = mark === '%' ? '%' : (SYMBOLS[mark] ?? currencyOf(mark));
    if (!known) return undefined;
    unit = known;
  }
  let digits = match[3]!;
  const [thousands, decimal] = decimalComma ? ['.', ','] : [',', '.'];
  const at = digits.lastIndexOf(decimal!);
  let whole = at < 0 ? digits : digits.slice(0, at);
  const part = at < 0 ? '' : digits.slice(at + 1);
  if (part.includes(thousands!) || whole.includes(decimal!)) return undefined;
  if (whole.includes(thousands!)) {
    // Thousands come in threes (or lakhs, 12,34,567) and never start with 0; anything else isn't a number.
    if (!/^[1-9]\d{0,2}(?:[.,]\d{2,3})*[.,]\d{3}$/.test(whole)) return undefined;
    whole = whole.split(thousands!).join('');
  }
  digits = `${whole || '0'}${part ? `.${part}` : ''}`;
  const value = Number(digits);
  return Number.isFinite(value) ? { value: sign * value, unit } : undefined;
}

// ── Dates ───────────────────────────────────────────────────────────────────

/** What a written date pins down: "March 2024" is a month, "Mar" has no year. */
export type DateForm = 'day' | 'month' | 'quarter' | 'year' | 'month-only';
export interface ParsedDate {
  /** Days since 1970-01-01. */
  day: number;
  form: DateForm;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthIndex = (word: string): number => {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w === 'sept') return 8;
  const short = MONTHS.indexOf(w);
  return short >= 0 ? short : FULL.indexOf(w);
};

const DAY = 86_400_000;
export const toDay = (y: number, m: number, d: number): number => Math.round(Date.UTC(y, m, d) / DAY);
export const fromDay = (day: number): Date => new Date(day * DAY);

function real(y: number, m: number, d: number, form: DateForm): ParsedDate | undefined {
  if (y < 1800 || y > 2300 || m < 0 || m > 11 || d < 1 || d > new Date(Date.UTC(y, m + 1, 0)).getUTCDate()) return undefined;
  return { day: toDay(y, m, d), form };
}
const fullYear = (text: string): number => (text.length === 2 ? (Number(text) < 70 ? 2000 : 1900) + Number(text) : Number(text));

/** Which comes first in 03/04/2024. */
export type DateOrder = 'dmy' | 'mdy';

const SLASHED = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})$/;

const withoutTime = (raw: string) =>
  raw
    .trim()
    .replace(/[T ]\d{1,2}:\d{2}.*$/i, '')
    .replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, '');

export function parseDate(raw: string, order: DateOrder = 'dmy'): ParsedDate | undefined {
  const text = withoutTime(raw);
  if (text.length < 3 || text.length > 24) return undefined;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (m) return real(+m[1]!, +m[2]! - 1, +m[3]!, 'day');
  m = SLASHED.exec(text);
  if (m) {
    let [first, second] = [+m[1]!, +m[2]!];
    // Only one reading makes sense when a part is above 12, whatever the column does.
    const swap = first > 12 ? false : second > 12 ? true : order === 'mdy';
    if (swap) [first, second] = [second, first];
    return real(fullYear(m[3]!), second - 1, first, 'day');
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]*([A-Za-z]{3,9})\.?[\s\-/.,]*(\d{4}|\d{2})$/.exec(text);
  if (m && monthIndex(m[2]!) >= 0) return real(fullYear(m[3]!), monthIndex(m[2]!), +m[1]!, 'day');
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(text);
  if (m && monthIndex(m[1]!) >= 0) return real(+m[3]!, monthIndex(m[1]!), +m[2]!, 'day');
  m = /^([A-Za-z]{3,9})\.?[\s\-/']*(\d{4}|\d{2})$/.exec(text);
  if (m && monthIndex(m[1]!) >= 0) return real(fullYear(m[2]!), monthIndex(m[1]!), 1, 'month');
  m = /^(\d{4})[-/.\s]?([A-Za-z]{3,9})$/.exec(text);
  if (m && monthIndex(m[2]!) >= 0) return real(+m[1]!, monthIndex(m[2]!), 1, 'month');
  m = /^(\d{4})[-/.](\d{1,2})$/.exec(text);
  if (m) return real(+m[1]!, +m[2]! - 1, 1, 'month');
  m = /^(\d{1,2})[-/.](\d{4})$/.exec(text);
  if (m) return real(+m[2]!, +m[1]! - 1, 1, 'month');
  m = /^(?:(\d{4})[\s\-/]*Q([1-4])|Q([1-4])[\s\-/']*(\d{4}))$/i.exec(text);
  if (m) return real(+(m[1] ?? m[4])!, (+(m[2] ?? m[3])! - 1) * 3, 1, 'quarter');
  m = /^(?:FY\s?)?((?:19|20)\d{2})$/i.exec(text);
  if (m) return real(+m[1]!, 0, 1, 'year');
  // A bare month gets a stand-in year; the film never shows it.
  if (monthIndex(text) >= 0) return { day: toDay(2001, monthIndex(text), 1), form: 'month-only' };
  return undefined;
}

export interface OrderGuess {
  order: DateOrder;
  /** How the order was settled, for the notes. Undefined when nothing was ambiguous. */
  basis?: 'proven' | 'mixed' | 'sequence' | 'guess';
}

/** Works out whether 03/04 is 3 April or March 4 from the rest of the column. */
export function guessDateOrder(cells: string[]): OrderGuess {
  let dayFirst = 0;
  let monthFirst = 0;
  let unclear = 0;
  for (const cell of cells) {
    const m = SLASHED.exec(withoutTime(cell));
    if (!m) continue;
    if (+m[1]! > 12) dayFirst++;
    else if (+m[2]! > 12) monthFirst++;
    else if (m[1] !== m[2]) unclear++;
  }
  if (dayFirst + monthFirst + unclear === 0) return { order: 'dmy' };
  if (dayFirst && monthFirst) return { order: dayFirst >= monthFirst ? 'dmy' : 'mdy', basis: 'mixed' };
  if (dayFirst) return { order: 'dmy', basis: 'proven' };
  if (monthFirst) return { order: 'mdy', basis: 'proven' };
  // Every date is unclear. Files are usually in date order, so take the reading
  // that jumps around less from one row to the next.
  const travel = (order: DateOrder) => {
    let sum = 0;
    let last: number | undefined;
    for (const cell of cells) {
      const day = parseDate(cell, order)?.day;
      if (day === undefined) continue;
      if (last !== undefined) sum += Math.abs(day - last);
      last = day;
    }
    return sum;
  };
  const [dmy, mdy] = [travel('dmy'), travel('mdy')];
  if (Math.max(dmy, mdy) > 1.5 * Math.min(dmy, mdy)) return { order: dmy < mdy ? 'dmy' : 'mdy', basis: 'sequence' };
  return { order: 'dmy', basis: 'guess' };
}

// ── Periods ─────────────────────────────────────────────────────────────────

/** The first day of the period a day falls in. Weeks start on Monday. */
export function periodStart(day: number, grain: Grain): number {
  const date = fromDay(day);
  const [y, m] = [date.getUTCFullYear(), date.getUTCMonth()];
  switch (grain) {
    case 'day':
      return day;
    case 'week':
      return day - ((date.getUTCDay() + 6) % 7);
    case 'month':
      return toDay(y, m, 1);
    case 'quarter':
      return toDay(y, m - (m % 3), 1);
    case 'year':
      return toDay(y, 0, 1);
  }
}

export function nextPeriod(start: number, grain: Grain): number {
  if (grain === 'day') return start + 1;
  if (grain === 'week') return start + 7;
  const date = fromDay(start);
  const step = grain === 'month' ? 1 : grain === 'quarter' ? 3 : 12;
  return toDay(date.getUTCFullYear(), date.getUTCMonth() + step, 1);
}

const title = (word: string) => word[0]!.toUpperCase() + word.slice(1);
export const MONTH_NAMES = FULL.map(title);
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "March 2024", "Q1 2024", "the week of 4 March 2024". */
export function periodName(start: number, grain: Grain, noYear = false): string {
  const date = fromDay(start);
  const y = date.getUTCFullYear();
  const month = MONTH_NAMES[date.getUTCMonth()]!;
  switch (grain) {
    case 'day':
      return `${date.getUTCDate()} ${month} ${y}`;
    case 'week':
      return `the week of ${date.getUTCDate()} ${month} ${y}`;
    case 'month':
      return noYear ? month : `${month} ${y}`;
    case 'quarter':
      return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${y}`;
    case 'year':
      return String(y);
  }
}

/** The short form for the bottom of a chart. */
export function periodShort(start: number, grain: Grain, noYear = false): string {
  const date = fromDay(start);
  const y = date.getUTCFullYear();
  const month = title(MONTHS[date.getUTCMonth()]!);
  if (grain === 'day' || grain === 'week') return `${date.getUTCDate()} ${month} ${y}`;
  if (grain === 'month') return noYear ? month : `${month} ${y}`;
  return periodName(start, grain);
}

// ── Showing numbers ─────────────────────────────────────────────────────────

const plain = (value: number, digits: number) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value);

const SPOKEN: Record<string, string> = { R: 'rand', $: 'dollars', '€': 'euros', '£': 'pounds', '¥': 'yen', '₹': 'rupees', '₦': 'naira', MT: 'meticais', KSh: 'shillings' };

/** Rounded for the screen and the voice: "R4.2 million", "48,200", "3.7%". */
export function showNumber(value: number, unit = ''): { text: string; say: string; exact?: string } {
  const size = Math.abs(value);
  let body: string;
  if (size >= 999.5e6) body = `${plain(value / 1e9, size >= 99.5e9 ? 0 : size >= 9.95e9 ? 1 : 2)} billion`;
  else if (size >= 999_500) body = `${plain(value / 1e6, size >= 99.5e6 ? 0 : size >= 9.95e6 ? 1 : 2)} million`;
  else if (size >= 10_000) body = plain(Number(value.toPrecision(3)), 0);
  else if (size >= 100 || Number.isInteger(value)) body = plain(value, 0);
  else if (size >= 10) body = plain(value, 1);
  else if (size >= 1) body = plain(value, 2);
  // Below 1, places after the point say little: 0.00034 has to stay 0.00034.
  else body = plain(Number(value.toPrecision(3)), 20);
  const exactBody = size >= 1 ? plain(value, 2) : plain(Number(value.toPrecision(6)), 20);
  const put = (text: string) => {
    if (!unit) return text;
    if (unit === '%') return `${text}%`;
    const bare = text.replace(/^-/, '');
    const joined = /^[A-Za-z]{2,}$/.test(unit) ? `${unit} ${bare}` : `${unit}${bare}`;
    return text.startsWith('-') ? `-${joined}` : joined;
  };
  const text = put(body);
  const exact = put(exactBody);
  const say = !unit ? body : unit === '%' ? `${body} percent` : `${body} ${SPOKEN[unit] ?? unit}`;
  return { text, say: say.replace(/^-/, 'minus '), ...(exact !== text && { exact }) };
}

export function showShare(value: number): { text: string; say: string; exact?: string } {
  const pct = value * 100;
  const size = Math.abs(pct);
  const body = plain(pct, size < 10 && !Number.isInteger(pct) ? 1 : 0);
  const exact = `${plain(pct, 2)}%`;
  // 99.7% is not all of it, and 0.04% is not none.
  if (size < 100 && plain(size, size < 10 ? 1 : 0) === '100') return { text: 'more than 99%', say: 'more than 99 percent', exact };
  if (size > 0 && body.replace('-', '') === '0') return { text: 'less than 0.1%', say: 'less than 0.1 percent', exact };
  return { text: `${body}%`, say: `${body} percent`, ...(exact !== `${body}%` && { exact }) };
}
