/**
 * What a question actually says: its dates, its numbers and its words. The
 * grammar (grammar.ts) only lets the model use these, so it cannot make up a
 * value the person never typed. Pure and DOM-free.
 */
import { findDates, type DatePhrase } from './dates';
import { distance } from './link';

export interface NumberMention {
  /** As typed, such as "10k". */
  text: string;
  value: number;
  /** Written in digits. "one" and "ten" are offered to the model, but not missed when unused. */
  digits: boolean;
  /** The comparisons its surroundings allow: "over 50" is only ever ">". */
  ops: NumberOp[];
}

export const NUMBER_OPS = ['=', '!=', '>', '>=', '<', '<='] as const;
export type NumberOp = (typeof NUMBER_OPS)[number];
export const DATE_OPS = ['in', 'before', 'after', 'since', 'until'] as const;
export type DateOp = (typeof DATE_OPS)[number];

export interface Mentions {
  dates: DatePhrase[];
  /** For each date, how it can be compared. */
  dateOps: Map<DatePhrase, DateOp[]>;
  numbers: NumberMention[];
  /** Runs of up to five words that could be a value, longest runs last. */
  spans: string[];
  /** The question may be about blank cells: "no assignee", "not filled in", "still open". */
  blanks: boolean;
  /** The question may want just one: "biggest", "which … most". */
  single: boolean;
  /** The question leaves something out: "not", "except", "without". */
  negated: boolean;
  /** The question may want one line per something: "per", "by", "which … most". */
  grouped: boolean;
  /** The question may want something worked out, not just rows. */
  calculated: boolean;
  /** Values said right after "not", "except" and the like: "not in Porto or Faro" has two. */
  without: Set<string>;
  /** Words said as if they were a value, so worth offering even when no row has them. */
  named: Set<string>;
  /** What stands after "per", "by", "each", or "which" with "most": up to three words each. */
  per: string[];
  /** "per week", "monthly". */
  grain?: 'day' | 'week' | 'month' | 'quarter' | 'year';
  /** "top 5", "the ten newest": only ever how many to show. */
  cut?: number;
  /** The question talks about how a word starts or ends. */
  edges: boolean;
}

const NEGATED =
  /\b(not|no|non|never|without|except|exclud\w*|ignor\w*|other than|besides|apart from|aside from|but|outside|minus|everything else|anyone else)\b|n['’]t\b|\b(dont|doesnt|didnt|hasnt|havent|isnt|arent|wasnt|werent)\b/i;
const GROUPED =
  /\b(per|by|each|every|which|top|bottom|most|least|fewest|common|breakdown|broken down|split|group(ed|s)?|across|versus|vs|compare|distribution|rank(ed|ing)?|daily|weekly|monthly|quarterly|yearly|annual(ly)?|[a-z]{3,}est)\b/i;
const CALCULATED = [
  'average', 'total', 'count', 'number', 'many', 'much', 'mean', 'median', 'sum', 'maximum', 'minimum', 'max', 'min', 'avg', 'different', 'distinct', 'unique',
  'spend', 'spent', 'spending', 'headcount', 'overall', 'altogether', 'combined', 'range',
];

const NOT_JUST_BEFORE =
  /(\b(not|no|non|never|without|except(ing)?|exclud(e|es|ing)|ignor(e|es|ing)|other than|besides|apart from|aside from|outside( of)?|minus|but)|n['’]t)(\s+(for|in|at|from|by|the|a|an|any|\w+ing|\w+ed))*\s*$/i;

/** Whether "not" and the like goes with this value, also further down a list. */
function isWithout(question: string, value: string): boolean {
  let before = question.slice(0, question.indexOf(value));
  for (let i = 0; i < 5; i++) {
    if (NOT_JUST_BEFORE.test(before)) return true;
    const list = /^([\s\S]*?)\S+(\s*,(\s*(and|or|nor))?|\s+(and|or|nor))\s*$/i.exec(before);
    if (!list) return false;
    before = list[1]!;
  }
  return false;
}

const LIKE_A_VALUE = /\b(in|from|for|with|called|named|about|like|mention(s|ing|ed)?|contain(s|ing)?|includ(es|ing)|says?|saying)\s+(the\s+)?$/i;
function isNamed(question: string, value: string): boolean {
  const at = question.indexOf(value);
  const before = question.slice(0, at);
  if (/["“”'‘]$/.test(before)) return true;
  // A capital in the middle of a sentence, as in "orders Paris sent".
  if (/^\p{Lu}/u.test(value) && /\S/.test(before) && !/[.!?]\s*$/.test(before)) return true;
  return LIKE_A_VALUE.test(before) || (/\d/.test(value) && /[a-z]/i.test(value));
}

const GRAIN = /\b(?:per|by|each|every)\s+(day|week|month|quarter|year)\b|\b(daily|weekly|monthly|quarterly|yearly|annual(?:ly)?)\b/i;
const GRAIN_WORD: Record<string, NonNullable<Mentions['grain']>> = { daily: 'day', weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year', annual: 'year', annually: 'year' };
function findPer(question: string): Pick<Mentions, 'per' | 'grain'> {
  const per: string[] = [];
  const next = (from: number) => question.slice(from).match(/^\s*((?:[\w'’-]+\s*){1,3})/)?.[1]?.trim();
  const most = /\b(most|fewest|least|highest|lowest|best|worst|biggest|largest|smallest)\b/i.test(question);
  for (const m of question.matchAll(/\b(per|by|each|every|across|which|what)\b/gi)) {
    const word = m[1]!.toLowerCase();
    if ((word === 'which' || word === 'what') && !most) continue;
    if (word === 'by' && /\b(sort(ed)?|order(ed)?|rank(ed)?)\s*$/i.test(question.slice(0, m.index))) continue;
    // "per day excluding bots" is about days, not bots.
    const words = next(m.index + m[0].length)?.replace(/\s*\b(excluding|except|without|not|in|on|at|for|from|with|where|this|last|since|over|under|before|after|between|do|does|did|is|are|has|have|had|was|were|the)\b.*$/i, '');
    if (words) per.push(words);
  }
  const top = /\b(?:top|bottom)\s+(?:\w+\s+)??(?=[a-z])/i.exec(question);
  if (top) per.push(next(top.index + top[0].length) ?? '');
  const g = GRAIN.exec(question);
  const word = (g?.[1] ?? g?.[2])?.toLowerCase();
  const grain = word === undefined ? undefined : (GRAIN_WORD[word] ?? (word as Mentions['grain']));
  return { per: per.filter(Boolean), ...(grain ? { grain } : {}) };
}

/** What stands just before and after a number says how it is compared. Nothing certain: anything goes. */
const isCut = (before: string, after: string) =>
  /\b(top|bottom|first|last|[a-z]{3,}est)\s*$/.test(before) || /^\s+(most|least|(?!interest|forest|request)[a-z]{3,}est)\b(?!\s+than)/.test(after);

function numberOps(before: string, after: string, negated: boolean): NumberOp[] {
  if (isCut(before, after)) return [];
  if (/^\s*(\w+\s+)?(or|and)\s+(more|up|above|over|higher|bigger|greater|larger|longer|older|later|upwards?)\b|^\s*(\+|plus\b)/.test(after)) return ['>='];
  if (/^\s*(\w+\s+)?(or|and)\s+(less|lower|below|under|fewer|smaller|cheaper|shorter|younger|down)\b/.test(after)) return ['<='];
  if (/\b(at least|no (less|fewer) than|not (less|fewer) than|minimum( of)?|>=)\s*\S?$/.test(before)) return ['>='];
  if (/\b(at most|up to|no more than|not more than|maximum( of)?|<=)\s*\S?$/.test(before)) return ['<='];
  if (negated) return [...NUMBER_OPS];
  if (/(\b(over|above|exceed(s|ing)?|(more|[a-z]{3,}er) than)|(?<!<)>)\s*\S?$/.test(before)) {
    return /\b(less|fewer|lower|smaller|cheaper|shorter|younger|faster|under) than\s*\S?$/.test(before) ? ['<'] : ['>'];
  }
  if (/(\b(under|below|beneath|less than)|<)\s*\S?$/.test(before)) return ['<'];
  return ['=', '>', '>=', '<', '<='];
}

function dateOps(before: string, negated: boolean): DateOp[] {
  const b = before.replace(/\b(the|end of|start of|beginning of)\s*$/, '');
  if (/\b(before|prior to|earlier than|older than)\s*$/.test(b)) return ['before'];
  if (/\b(until|till|up to|through)\s*$/.test(b)) return ['until'];
  if (/\b(after|later than|newer than)\s*$/.test(b)) return ['after'];
  // "not seen since March" is about the time before it.
  if (/\bfrom\s*$/.test(b)) return ['in', 'since'];
  if (/\b(since|starting)\s*$/.test(b)) return negated ? ['since', 'before', 'until'] : ['since'];
  if (/\bby\s*$/.test(b)) return ['until', 'before', 'in'];
  return ['in'];
}

/** What no plan can do, said so plainly that no model is needed to see it. */
const BEYOND =
  /^\s*(please\s+|can you\s+|could you\s+)?(delete|remove|erase|update|change|edit|fix|write|send|email|draft|translate|rename|replace)\b|\bwhy\b|\b(predict|forecast)\w*\b|\bpercent(age)?s?\b|%|\b(rate|ratio)\b|\bshould (i|we|they|he|she)\b/i;
export const beyond = (question: string, names: string[]): boolean => {
  const word = BEYOND.exec(question)?.[0].trim().toLowerCase();
  return word !== undefined && !names.some((n) => n.toLowerCase().includes(word));
};

const BLANKS =
  /\b(no|not|never|none|without|missing|empty|blank|null|lacks?|lacking|yet|still|open|has|have|had|with|filled|un[a-z]{4,})\b|n['’]t\b|\b(dont|doesnt|didnt|hasnt|havent|isnt|arent|wasnt|werent)\b/i;
const SINGLE = /\b(most|least|top|best|worst|first|last|max(imum)?|min(imum)?|fewest|latest|one|single|[a-z]{3,}est|1)\b/i;

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, thousand: 1000, million: 1_000_000, dozen: 12,
};
const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mil: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9,
};

export function findNumbers(question: string, dates: DatePhrase[] = [], negated = false): NumberMention[] {
  const found: NumberMention[] = [];
  const seen = new Set<number>();
  const add = (said: string, value: number, digits: boolean, start: number) => {
    if (!Number.isFinite(value) || seen.has(value)) return;
    seen.add(value);
    found.push({ text: said, value, digits, ops: numberOps(text.slice(0, start), text.slice(start + said.length), negated) });
  };
  const text = question.toLowerCase();
  // "14 March 2025" is a date, not three numbers. A bare year can be either.
  const inDate = (start: number, end: number) =>
    dates.some((d) => start < d.end && end > d.start && !/^\d{4}$/.test(d.text));
  const digits = /(?<![\w.-])(-?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?: ?(k|m|mn|mil|b|bn)\b| (thousand|million|billion)\b)?(?![\w-]|\.\d)/g;
  for (const m of text.matchAll(digits)) {
    const start = m.index;
    if (inDate(start, start + m[0].length)) continue;
    const scale = SCALE[m[4] ?? m[5] ?? ''] ?? 1;
    const value = Number(`${m[1]}${m[2]!.replace(/,/g, '')}${m[3] ?? ''}`) * scale;
    add(m[0], Number(value.toPrecision(15)), true, start);
  }
  for (const m of text.matchAll(/(?<!\d ?)\b[a-z]+/g)) {
    const value = NUMBER_WORDS[m[0]];
    if (value !== undefined && !inDate(m.index, m.index + m[0].length)) add(m[0], value, false, m.index);
  }
  return found;
}

/** Words that never start or end a value, unless written with a capital ("IT", "US"). */
const STOP = new Set(
  (
    'a an the of in on at by to for from with without and or not no nor but is are was were be been being am do does did done have has had ' +
    'i me my we us our you your it its they them their this that these those there here who whom whose which what when where why how ' +
    'show list find give get tell see want need count total sum average avg mean many much more most less least fewer few than over under above ' +
    'below between per each every all any some only just also both either neither except excluding including other others as if then so please ' +
    'can could would should will may might must rows row records record entries column columns file table data top bottom highest lowest ' +
    'biggest smallest largest first last latest before after since until during within about around exactly up down out off'
  ).split(' '),
);

const MAX_WORDS = 5;
const MAX_SPANS = 90;

export function findSpans(question: string): string[] {
  const spans = new Set<string>();
  for (const m of question.matchAll(/["“”]([^"“”]{1,80})["“”]|(?<!\w)['‘]([^'‘’]{1,80})['’](?!\w)/g)) spans.add((m[1] ?? m[2])!.trim());
  // Punctuation ends a value: "Lisbon, Porto and Faro" is three of them.
  const parts = question.replace(/["“”]/g, ' ').split(/[,;:?!()]+(?=\s|$)|\.(?=\s|$)|\s[-–—]\s/);
  const runs: string[][] = parts.map((p) => p.split(/\s+/).filter(Boolean));
  const edge = (word: string) => STOP.has(word) || word === 'I' || /^I['’]/.test(word);
  for (let n = 1; n <= MAX_WORDS; n++) {
    for (const words of runs) {
      for (let i = 0; i + n <= words.length; i++) {
        const run = words.slice(i, i + n);
        if (edge(run[0]!) || edge(run[n - 1]!)) continue;
        const text = run.join(' ').replace(/^['‘’]+|['‘’]+$/g, '');
        if (!text || spans.size >= MAX_SPANS) continue;
        spans.add(text);
        if (/['’]s$/.test(text)) spans.add(text.replace(/['’]s$/, ''));
      }
    }
  }
  return [...spans];
}

export function findMentions(question: string, today: string): Mentions {
  const dates = findDates(question, today);
  const negated = NEGATED.test(question);
  // "last" in "last quarter" asks for nothing.
  const rest = dates.reduce((q, d) => q.slice(0, d.start) + ' '.repeat(d.end - d.start) + q.slice(d.end), question);
  const grouped = GROUPED.test(rest);
  const numbers = findNumbers(question, dates, negated);
  const spans = findSpans(question);
  const cut = numbers.find((n) => n.ops.length === 0)?.value;
  const words = rest.toLowerCase().match(/[a-z]+/g) ?? [];
  // "avrage" and "totl" count too.
  const calculated = grouped || words.some((w) => CALCULATED.some((c) => w === c || (c.length > 4 && distance(w, c, 1) <= 1)));
  return {
    dates,
    dateOps: new Map(dates.map((d) => [d, dateOps(question.slice(0, d.start).toLowerCase(), negated)])),
    numbers,
    spans,
    blanks: BLANKS.test(question),
    // "lowest first" is an order, not one row.
    single: SINGLE.test(rest.replace(/\b\w+ first\b/gi, ' ')),
    negated,
    grouped,
    without: new Set(spans.filter((s) => isWithout(question, s))),
    named: new Set(spans.filter((s) => isNamed(question, s))),
    ...findPer(rest),
    ...(cut === undefined ? {} : { cut }),
    calculated,
    edges: /\b(start|begin|end)(s|ing|ning)?\b/i.test(question),
  };
}
