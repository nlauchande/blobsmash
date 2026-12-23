/**
 * The shapes the data film is made of. Everything here can be sent between the
 * worker and the page, and written into the standalone HTML film, as JSON.
 */

export type Grain = 'day' | 'week' | 'month' | 'quarter' | 'year';

/**
 * How a number was worked out. Kept as data, not only as a sentence, so the
 * same number can be worked out a second time from its rows (see verifyFacts).
 */
export type Op =
  /** How many rows. */
  | { op: 'count' }
  /** The measure, added up over the rows. */
  | { op: 'sum' }
  /** The measure, averaged over the rows. */
  | { op: 'mean' }
  /** Added up over the rows, divided by n (periods, or dots). */
  | { op: 'per'; n: number }
  /** Rows divided by n (dots). */
  | { op: 'countPer'; n: number }
  /** The middle value when each period is worked out on its own. */
  | { op: 'medianPeriod' }
  /** The middle value over the rows. */
  | { op: 'median' }
  /** How many different periods, years or groups the rows fall in. */
  | { op: 'distinct'; by: 'period' | 'year' | 'group'; split?: number }
  /** Fact a as a part of fact b. */
  | { op: 'share'; a: string; b: string }
  /** Fact a divided by fact b, as "2.4 times". */
  | { op: 'times'; a: string; b: string }
  /** From fact a to fact b, as a percentage of a. Said without a sign. */
  | { op: 'change'; a: string; b: string }
  /** From fact a to fact b, in the measure's own unit. Said without a sign. */
  | { op: 'diff'; a: string; b: string }
  /** How much a group's own change (a to b) makes of the whole change (c to d). */
  | { op: 'shareOfChange'; a: string; b: string; c: string; d: string }
  /** The row's number in the file. */
  | { op: 'rowNumber' }
  /** Words from the file: a period, a group or a column name. */
  | { op: 'label' };

/** One thing the film says, and where it came from. */
export interface Fact {
  id: string;
  op: Op;
  /** Undefined for words from the file. */
  value?: number;
  /** As shown on screen. */
  text: string;
  /** As read aloud. */
  say: string;
  /** The unrounded value, when `text` is rounded. */
  exact?: string;
  /** A plain sentence: what was added up, and which rows. */
  how: string;
  /** How many rows are behind it. */
  rowCount: number;
  /** Their row numbers in the file, as "2 to 40, 44". Shortened when long. */
  rowNumbers: string;
}

/** A piece of a line: plain words, or a fact by id. */
export type Segment = { t: string } | { f: string };

export interface Line {
  segments: Segment[];
  /** Seconds from the start of the scene. */
  at: number;
  dur: number;
}

export interface Mark {
  /** Period index. */
  i: number;
  /** Facts drawn beside the point. */
  label?: string;
  value?: string;
}

export type Chart =
  | { type: 'field' }
  | {
      type: 'time';
      marks: Mark[];
      /** Periods to stand out; the others are dimmed. */
      hot?: [number, number];
      /** Periods lifted out of the chart. */
      removed?: number[];
      /** A flat level drawn across some periods, with a fact as its label. */
      levels?: { from: number; to: number; y: number; fact: string }[];
      /** Draw the line gradually instead of all at once. */
      drawOn?: boolean;
      /** Show nothing after this period yet: the next scene reveals it. */
      until?: number;
      /** Group shown in the strong colour. */
      hero?: number;
    }
  | {
      type: 'lines';
      a: number;
      /** Another group, or everything but `a`. */
      b: number | 'rest';
      mark?: number;
      until?: number;
      /** Facts; '' stands for everything else. */
      names: [string, string];
    }
  | { type: 'piles'; hero: number; value?: string; /** Bar lengths, when they aren't the whole file's: one per group. */ sizes?: number[] }
  | { type: 'season'; peak: number; values: number[]; /** How many of the dots belong to each slot, as a share. */ weights: number[]; labels: string[]; peakFact: string }
  | { type: 'checklist'; items: { text: string; found: boolean }[] };

export interface Scene {
  id: string;
  /** Seconds from the start of the film. */
  start: number;
  dur: number;
  /** The one big thing on screen, and a few words under it. */
  hero?: { fact?: string; text?: string; note: Segment[] };
  lines: Line[];
  chart: Chart;
  /** The turn of the film: shown on a flooded background. */
  flood?: boolean;
}

export interface FilmGroup {
  name: string;
  /** One value per period; null where there are no rows. Empty without a time column. */
  values: (number | null)[];
  /** The whole file: the sum, or the average for an averaged measure. */
  total: number;
}

export interface Film {
  title: string;
  /** What kind of finding leads, or 'none'. */
  story: string;
  dur: number;
  scenes: Scene[];
  facts: Record<string, Fact>;
  /** One value per full period; null where a period has no rows. */
  series: (number | null)[];
  periodLabels: string[];
  groups: FilmGroup[];
  /** Dots: which period and group each belongs to. */
  dots: [period: number, group: number][];
  /** Whether columns of dots can stand on zero (sums that are never negative). */
  stacked: boolean;
}

/** One thing the story picker looked for, shown under the film. */
export interface Looked {
  /** Tells this finding apart from another of its kind in another column; asks for it by name. */
  id: string;
  kind: string;
  label: string;
  verdict: 'lead' | 'held' | 'weak' | 'not-possible';
  why: string;
}

export interface FilmResult {
  film: Film;
  looked: Looked[];
  /** What was done with the file before the story: rows left out and guesses made. */
  notes: string[];
  measures: { name: string; column: number }[];
  measure: number;
  sheets?: { index: number; name: string; rows: number }[];
  sheet?: number;
}
