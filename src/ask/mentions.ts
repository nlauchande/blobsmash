/**
 * What a question actually says: its dates, its numbers and its words. The
 * grammar (grammar.ts) only lets the model use these, so it cannot make up a
 * value the person never typed. Pure and DOM-free.
 */
import { findDates, type DatePhrase } from './dates';

export interface NumberMention {
  /** As typed, such as "10k". */
  text: string;
  value: number;
  /** Written in digits. "one" and "ten" are offered to the model, but not missed when unused. */
  digits: boolean;
}

export interface Mentions {
  dates: DatePhrase[];
  numbers: NumberMention[];
  /** Runs of up to five words that could be a value, longest runs last. */
  spans: string[];
  /** The question may be about blank cells: "no assignee", "not filled in", "still open". */
  blanks: boolean;
  /** The question may want just one: "biggest", "which … most". */
  single: boolean;
}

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

export function findNumbers(question: string, dates: DatePhrase[] = []): NumberMention[] {
  const found: NumberMention[] = [];
  const seen = new Set<number>();
  const add = (text: string, value: number, digits: boolean) => {
    if (!Number.isFinite(value) || seen.has(value)) return;
    seen.add(value);
    found.push({ text, value, digits });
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
    add(m[0], Number(value.toPrecision(15)), true);
  }
  for (const m of text.matchAll(/(?<!\d ?)\b[a-z]+/g)) {
    const value = NUMBER_WORDS[m[0]];
    if (value !== undefined && !inDate(m.index, m.index + m[0].length)) add(m[0], value, false);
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
  const edge = (word: string) => STOP.has(word);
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
  return { dates, numbers: findNumbers(question, dates), spans: findSpans(question), blanks: BLANKS.test(question), single: SINGLE.test(question) };
}
