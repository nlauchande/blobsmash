/**
 * Finds the dates people write in a question ("last quarter", "14 March",
 * "Q1 2025", "past 30 days") and works out the days they mean. The model never
 * does date arithmetic: it only says which of these phrases goes with which
 * column. Pure and DOM-free. Days are plain YYYY-MM-DD strings, inclusive.
 */

export interface DatePhrase {
  /** The phrase as the model sees and repeats it, in lower case. */
  text: string;
  from: string;
  to: string;
  /** Where it sits in the question. */
  start: number;
  end: number;
  /** Set when the day and month could be the other way round (3/4/2026). */
  ambiguous?: boolean;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WORDS: Record<string, number> = {
  a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => Date.UTC(y, m, d);
/** The same day of the month `n` months away, or that month's last day. */
function addMonths(t: number, n: number): number {
  const d = new Date(t);
  const last = new Date(utc(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
  return utc(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(d.getUTCDate(), last));
}

/** Today in the person's own time zone. */
export function localToday(now = new Date()): string {
  return iso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** The calendar period `offset` units away from the one holding `today` (weeks start on Monday). */
export function period(unit: Unit, offset: number, today: string): { from: string; to: string } {
  const t = Date.parse(today);
  const now = new Date(t);
  const [y, m] = [now.getUTCFullYear(), now.getUTCMonth()];
  switch (unit) {
    case 'day':
      return { from: iso(t + offset * DAY), to: iso(t + offset * DAY) };
    case 'week': {
      const monday = t - ((now.getUTCDay() + 6) % 7) * DAY + offset * 7 * DAY;
      return { from: iso(monday), to: iso(monday + 6 * DAY) };
    }
    case 'month':
      return { from: iso(utc(y, m + offset, 1)), to: iso(utc(y, m + offset + 1, 0)) };
    case 'quarter': {
      const q = Math.floor(m / 3) * 3 + offset * 3;
      return { from: iso(utc(y, q, 1)), to: iso(utc(y, q + 3, 0)) };
    }
    case 'year':
      return { from: iso(utc(y + offset, 0, 1)), to: iso(utc(y + offset, 12, 0)) };
  }
}

/** The last (or next) `n` units, ending (or starting) today. */
function rolling(n: number, unit: Unit, back: boolean, today: string): { from: string; to: string } {
  const t = Date.parse(today);
  const far = (sign: number) =>
    unit === 'day' || unit === 'week' ? t + sign * n * (unit === 'week' ? 7 : 1) * DAY : addMonths(t, sign * n * { month: 1, quarter: 3, year: 12 }[unit]);
  return back ? { from: iso(far(-1) + DAY), to: today } : { from: today, to: iso(far(1) - DAY) };
}

const month = (name: string) => MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3)));
const count = (word: string) => WORDS[word] ?? Number(word);

const LONG = MONTHS.join('|');
const ANY_MONTH = `${LONG}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec`;
const UNIT = '(day|week|month|quarter|year)s?';
const N = `(\\d{1,4}|${Object.keys(WORDS).join('|')})`;

type Reader = (m: RegExpExecArray, today: string) => { from: string; to: string; ambiguous?: boolean } | undefined;

const oneDay = (y: number, m: number, d: number) => {
  const t = utc(y, m, d);
  // 31 February is not a day.
  if (new Date(t).getUTCDate() !== d || m < 0 || m > 11) return undefined;
  return { from: iso(t), to: iso(t) };
};
const wholeMonth = (y: number, m: number) => ({ from: iso(utc(y, m, 1)), to: iso(utc(y, m + 1, 0)) });
const yearOf = (today: string) => Number(today.slice(0, 4));
const monthOf = (today: string) => Number(today.slice(5, 7)) - 1;

/** Longest and most specific first: a later pattern never re-reads text an earlier one took. */
const PATTERNS: [RegExp, Reader][] = [
  [/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => oneDay(+m[1]!, +m[2]! - 1, +m[3]!)],
  [
    /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g,
    (m) => {
      const [a, b, y] = [+m[1]!, +m[2]!, +m[3]!];
      if (b > 12) return oneDay(y, a - 1, b);
      const day = oneDay(y, b - 1, a);
      return day && { ...day, ...(a <= 12 && a !== b ? { ambiguous: true } : {}) };
    },
  ],
  [
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${ANY_MONTH})\\b\\.?(?:,? (\\d{4})\\b)?`, 'g'),
    (m, today) => recentDay(m[3], month(m[2]!), +m[1]!, today),
  ],
  [
    new RegExp(`\\b(${ANY_MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d|[%k,.]\\d)(?:,? (\\d{4})\\b)?`, 'g'),
    (m, today) => recentDay(m[3], month(m[1]!), +m[2]!, today),
  ],
  [new RegExp(`\\b(${ANY_MONTH})\\.?(?: of)?,? (\\d{4})\\b`, 'g'), (m) => wholeMonth(+m[2]!, month(m[1]!))],
  [/\b(\d{4})-(\d{2})\b/g, (m) => (+m[2]! >= 1 && +m[2]! <= 12 ? wholeMonth(+m[1]!, +m[2]! - 1) : undefined)],
  [/\bq([1-4])(?: of)?[ -/]?(\d{4})\b/g, (m) => quarter(+m[2]!, +m[1]!)],
  [/\b(\d{4})[ -]?q([1-4])\b/g, (m) => quarter(+m[1]!, +m[2]!)],
  [
    /\b(first|second|third|fourth|last) quarter of (\d{4})\b/g,
    (m) => quarter(+m[2]!, { first: 1, second: 2, third: 3, fourth: 4, last: 4 }[m[1]!]!),
  ],
  [
    /\bq([1-4])\b/g,
    (m, today) => {
      const q = quarter(yearOf(today), +m[1]!);
      return q.from <= today ? q : quarter(yearOf(today) - 1, +m[1]!);
    },
  ],
  [new RegExp(`\\b(?:last|past|previous) ${N} ${UNIT}\\b`, 'g'), (m, today) => rolling(count(m[1]!), m[2] as Unit, true, today)],
  [new RegExp(`\\b(?:next|coming) ${N} ${UNIT}\\b`, 'g'), (m, today) => rolling(count(m[1]!), m[2] as Unit, false, today)],
  [
    new RegExp(`\\b${N} ${UNIT} ago\\b`, 'g'),
    (m, today) => {
      const unit = m[2] as Unit;
      const from = rolling(count(m[1]!), unit, true, today).from;
      const day = iso(Date.parse(from) - DAY);
      return { from: day, to: day };
    },
  ],
  [/\b(?:year to date|ytd|so far this year)\b/g, (_, today) => ({ from: `${yearOf(today)}-01-01`, to: today })],
  [/\b(?:past) (day|week|month|quarter|year)\b/g, (m, today) => rolling(1, m[1] as Unit, true, today)],
  [/\b(?:last|previous) (day|week|month|quarter|year)\b/g, (m, today) => period(m[1] as Unit, -1, today)],
  [/\b(?:this|current) (day|week|month|quarter|year)\b/g, (m, today) => period(m[1] as Unit, 0, today)],
  [/\b(?:next) (day|week|month|quarter|year)\b/g, (m, today) => period(m[1] as Unit, 1, today)],
  [/\btoday\b/g, (_, today) => period('day', 0, today)],
  [/\byesterday\b/g, (_, today) => period('day', -1, today)],
  [/\btomorrow\b/g, (_, today) => period('day', 1, today)],
  [
    new RegExp(`\\blast (${WEEKDAYS.join('|')})\\b`, 'g'),
    (m, today) => {
      const t = Date.parse(today);
      const back = (new Date(t).getUTCDay() - WEEKDAYS.indexOf(m[1]!) + 7) % 7 || 7;
      return { from: iso(t - back * DAY), to: iso(t - back * DAY) };
    },
  ],
  // A month on its own is the latest one that has started. "may" and "march"
  // are ordinary words too, so those need a word like "in" before them.
  [
    new RegExp(`\\b(?:(?:last|this) )?(${MONTHS.filter((m) => m !== 'may' && m !== 'march').join('|')})\\b`, 'g'),
    (m, today) => recentMonth(m[1]!, today),
  ],
  [/(?<=\b(?:in|since|before|after|during|from|until|till|and|to|of|for|between|or) )(march|may)\b/g, (m, today) => recentMonth(m[1]!, today)],
  [/\b(?:last|this) (march|may)\b/g, (m, today) => recentMonth(m[1]!, today)],
  [/(?<![\d.,/-])((?:19|20)\d{2})(?![\d/%-]|[.,]\d)\b/g, (m) => ({ from: `${m[1]}-01-01`, to: `${m[1]}-12-31` })],
];

function quarter(year: number, q: number) {
  return { from: iso(utc(year, (q - 1) * 3, 1)), to: iso(utc(year, q * 3, 0)) };
}

function recentMonth(name: string, today: string) {
  const m = month(name);
  return wholeMonth(m <= monthOf(today) ? yearOf(today) : yearOf(today) - 1, m);
}

function recentDay(year: string | undefined, m: number, d: number, today: string) {
  if (year) return oneDay(+year, m, d);
  const now = oneDay(yearOf(today), m, d);
  return now && now.from <= today ? now : oneDay(yearOf(today) - 1, m, d);
}

/** One letter wrong, missing, extra or swapped. */
export function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** Fixes slips in the words that make up a date ("last qarter", "yestrday"). */
function fixSpelling(lower: string): string {
  const always = ['yesterday', 'tomorrow', 'january', 'february', 'august', 'september', 'october', 'november', 'december'];
  const units = ['week', 'weeks', 'month', 'months', 'quarter', 'quarters', 'year', 'years'];
  return lower
    .replace(/\blst(?= )/g, 'last')
    .replace(/[a-z]{6,}/g, (word) => always.find((w) => w !== word && nearly(word, w)) ?? word)
    .replace(new RegExp(`(\\b(?:last|past|previous|this|next|\\d+) )([a-z]{4,})\\b`, 'g'), (all, lead: string, word: string) => {
      const unit = word === 'days' || units.includes(word) ? undefined : units.find((w) => nearly(word, w));
      return unit ? lead + unit : all;
    });
}

/** Every date in the question, in the order it was written. */
export function findDates(question: string, today: string): DatePhrase[] {
  // Fixing a slip can move later words by a letter, which only shifts start/end.
  let left = fixSpelling(question.toLowerCase());
  const found: DatePhrase[] = [];
  for (const [pattern, read] of PATTERNS) {
    pattern.lastIndex = 0;
    for (const m of [...left.matchAll(pattern)]) {
      const range = read(m as RegExpExecArray, today);
      if (!range) continue;
      const start = m.index;
      const end = start + m[0].length;
      found.push({ text: m[0], ...range, start, end });
      left = left.slice(0, start) + '\u0000'.repeat(m[0].length) + left.slice(end);
    }
  }
  return found.sort((a, b) => a.start - b.start);
}
