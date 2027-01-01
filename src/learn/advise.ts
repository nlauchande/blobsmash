/**
 * The judgement calls, in plain words: what kind of question a column asks,
 * which columns to leave out, and what to be careful about in a result.
 * Pure functions, so each piece of advice can be tested.
 */
import { plural } from '../format';
import { LEAST_ROWS, MOST_CLASSES, type Task } from './limits';
import type { Report, Score } from './metrics';
import { isTime, isUsable, type ColumnStats, type Reading } from './sql';
import type { Trained } from './train';

const percent = (share: number) => {
  const value = share * 100;
  if (value > 0 && value < 1) return 'under 1%';
  if (value > 99 && value < 100) return 'over 99%';
  return `${Math.round(value)}%`;
};

/** "customer_id", "CustomerID", "Order No", "ref": names people give to labels rather than facts. */
const isIdName = (name: string) =>
  /(^|[\s_.\-])(id|ids|uuid|guid|key|ref|reference|no|nr|sku|serial|number|num)$/i.test(name.trim()) || /[a-z](ID|Id|Key|Ref|No)$/.test(name.trim());

/** How to read a column, or undefined when it can't be used at all. */
export function readingOf(stats: ColumnStats): Reading | undefined {
  if (!isUsable(stats)) return undefined;
  if (stats.family === 'number') return 'number';
  if (stats.family === 'date') return isTime(stats.type) ? 'time' : 'date';
  // A number column with the odd "n/a" or blank space reads as text; take it as the numbers it holds.
  if (stats.family === 'text' && stats.numeric >= 0.95 && stats.distinct > 20 && !stats.leadingZeros) return 'number';
  return 'category';
}

/** Why a column is better left out, or undefined to keep it. */
export function reasonToLeaveOut(stats: ColumnStats, totalRows = stats.rows): string | undefined {
  const reading = readingOf(stats);
  if (!reading) return 'holds lists or objects, which can’t be learned from';
  if (stats.filled === 0) return 'is empty';
  if (stats.distinct <= 1 && stats.filled === stats.rows) return 'has the same value in every row';
  if (stats.filled / stats.rows < 0.05) return 'is almost always blank';
  const unique = stats.distinct / stats.filled;
  const counting = stats.whole || stats.family === 'text';
  if (isIdName(stats.name) && counting && stats.distinct > 20 && (unique > 0.9 || /id$/i.test(stats.name.trim()))) {
    return 'looks like an ID: it names a row, it doesn’t describe it';
  }
  if (stats.whole && unique === 1 && stats.filled >= 50 && stats.range < totalRows * 1.5) return 'is a different whole number every time, like a serial number';
  if (reading === 'category') {
    if (stats.distinct > 20 && (stats.length >= 40 || stats.words >= 5)) return 'is free text; only repeated values can be learned from';
    if (stats.distinct > 50 && unique > 0.5) return 'is different in almost every row';
  }
  return undefined;
}

export interface TaskAdvice {
  task: Task;
  why: string;
  /** Why the other choice isn't possible, when it isn't. */
  onlyChoice?: string;
}

/** Categories or numbers? Undefined when the column can't be predicted at all. */
export function suggestTask(stats: ColumnStats): TaskAdvice | undefined {
  const reading = readingOf(stats);
  if (!reading || reading === 'date' || reading === 'time' || stats.distinct < 2) return undefined;
  const values = plural(stats.distinct, 'different value');
  if (reading === 'category') {
    return { task: 'classification', why: `it holds ${values} that aren’t numbers`, onlyChoice: 'This column isn’t numbers, so it can only be predicted as categories.' };
  }
  if (stats.distinct > MOST_CLASSES) {
    return { task: 'regression', why: 'it holds many different numbers', onlyChoice: `With more than ${MOST_CLASSES} different values, this can only be predicted as a number.` };
  }
  return (stats.whole && stats.distinct <= 10) || stats.distinct === 2
    ? { task: 'classification', why: `it only holds ${values}` }
    : { task: 'regression', why: `it holds ${values}, all numbers` };
}

/** Why a column can't be the one to predict, for the picker. */
export function whyNotPredict(stats: ColumnStats): string | undefined {
  if (suggestTask(stats)) return undefined;
  const reading = readingOf(stats);
  if (reading === 'date' || reading === 'time') return 'dates can’t be predicted';
  if (!reading) return 'lists or objects';
  return stats.filled ? 'always the same' : 'empty';
}

export interface Answers {
  /** Rows with an answer, and rows in all. */
  answered: number;
  rows: number;
  /** The most common answers with their counts; for categories only. */
  common: { label: string; count: number }[];
}

export interface Notice {
  text: string;
  /** Nothing can be trained until this is fixed. */
  stop?: boolean;
}

/** What to know before training. */
export function beforeTraining(target: string, task: Task, answers: Answers): Notice[] {
  const { answered, rows, common } = answers;
  if (answered < LEAST_ROWS) {
    return [{ stop: true, text: `Only ${plural(answered, 'row')} ${answered === 1 ? 'has' : 'have'} a value in “${target}”. It takes at least ${LEAST_ROWS} to learn from and test on; a few hundred is better.` }];
  }
  const out: Notice[] = [];
  if (task === 'classification') {
    if (common.length > MOST_CLASSES) {
      return [{ stop: true, text: `“${target}” has more than ${MOST_CLASSES} different values. That is too many to predict as categories: pick another column, or group the values first.` }];
    }
    if (common.length < 2) return [{ stop: true, text: `“${target}” always says the same, so there is nothing to predict.` }];
    const top = common[0]!;
    if (top.count / answered >= 0.9) {
      out.push({
        text: `${percent(top.count / answered)} of the rows say “${top.label}”, so always guessing that is already right ${percent(top.count / answered)} of the time. Look at how many of the others it finds, not only at how often it is right.`,
      });
    }
    if (common.length > 15) out.push({ text: `“${target}” has ${common.length} different values. The more there are, the harder each one is to get right; grouping some may help.` });
    const rare = common.filter((c) => c.count < 10);
    if (rare.length) {
      const names = rare.slice(0, 3).map((c) => `“${c.label}”`).join(', ');
      out.push({ text: `${names}${rare.length > 3 ? ` and ${rare.length - 3} more` : ''} ${rare.length === 1 ? 'appears' : 'appear'} in fewer than 10 rows: too few to learn well.` });
    }
  }
  if (answered < 300) out.push({ text: `${plural(answered, 'row')} is not much to learn from. The test below will be rough: expect different results on other rows.` });
  if (answered < rows) out.push({ text: `${plural(rows - answered, 'row')} without a value in “${target}” ${rows - answered === 1 ? 'is' : 'are'} left out.` });
  return out;
}

export interface Warning {
  text: string;
  /** A column worth leaving out, offered as a button. */
  column?: string;
}

/** What to be careful about in a result. */
export function afterTraining(trained: Pick<Trained, 'report' | 'leaks' | 'twins'>, target: string, dateColumns: string[]): Warning[] {
  const { report, leaks, twins } = trained;
  const out: Warning[] = [];
  for (const { column } of leaks.slice(0, 3)) {
    out.push({
      column,
      text: `“${column}” almost gives the answer away by itself. If it is only filled in once “${target}” is known, leave it out: you won’t have it when you need the guess.`,
    });
  }
  const almostPerfect = report.task === 'classification' ? report.accuracy >= 0.995 && report.baseline.accuracy < 0.95 : report.r2 >= 0.995;
  if (almostPerfect && leaks.length === 0) {
    out.push({ text: `This is nearly perfect, which is rare. Check that no column is worked out from “${target}”, or only known afterwards.` });
  }
  if (!isBetter(report)) {
    out.push({ text: 'It did no better than the simple guess, so these columns may say little about the answer. Don’t rely on its guesses.' });
  }
  if (twins >= 0.05) {
    out.push({ text: `${percent(twins)} of the test rows are exact copies of rows it learned from, so the result may look better than it is.` });
  }
  if (dateColumns.length) {
    out.push({ text: `Test rows were picked from the whole period in “${dateColumns[0]}”. Guessing about dates after the file ends is harder than this test.` });
  }
  return out;
}

export function isBetter(report: Report): boolean {
  return report.task === 'classification' ? report.accuracy > report.baseline.accuracy || report.f1 > report.baseline.f1 * 1.1 : report.mae < report.baseline.mae * 0.98;
}

/** The result in one or two sentences, always next to the simple guess. */
export function verdict(report: Score, target: string, format: (value: number) => string): { headline: string; compared: string } {
  if (report.task === 'classification') {
    return {
      headline: `Right ${percent(report.accuracy)} of the time`,
      compared: `on ${plural(report.testRows, 'row')} it had never seen. Always guessing “${report.baseline.label}” would be right ${percent(report.baseline.accuracy)} of the time.`,
    };
  }
  return {
    headline: `Off by ${format(report.mae)} on average`,
    compared: `on ${plural(report.testRows, 'row')} it had never seen. Always guessing the middle “${target}”, ${format(report.baseline.value)}, would be off by ${format(report.baseline.mae)}.`,
  };
}

// ── A second file ────────────────────────────────────────────────────────────

/** Lower case, with spaces, `_`, `-` and `.` removed. */
const squash = (name: string) => name.toLowerCase().replace(/[\s_\-.]+/g, '');

/** Finds the model's columns in another file by name, forgiving case and punctuation. */
export function findColumns<T extends { name: string }>(wanted: string[], columns: T[]): { found: T[]; missing: string[] } {
  const found: T[] = [];
  const missing: string[] = [];
  for (const name of wanted) {
    const loose = columns.filter((c) => squash(c.name) === squash(name));
    const match = columns.find((c) => c.name === name) ?? (loose.length === 1 ? loose[0] : undefined);
    if (match) found.push(match);
    else missing.push(name);
  }
  return { found, missing };
}

const list = (names: string[]) => {
  const quoted = names.slice(0, 5).map((n) => `“${n}”`);
  const more = names.length - quoted.length;
  if (more) return `${quoted.join(', ')} and ${more} more`;
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}` : quoted[0]!;
};

export const missingMessage = (file: string, missing: string[]) =>
  `“${file}” has no ${missing.length === 1 ? 'column' : 'columns'} ${list(missing)}, which the model learned from. Add or rename ${missing.length === 1 ? 'it' : 'them'}, or train again without ${missing.length === 1 ? 'it' : 'them'}.`;

const READS: Record<Reading, string> = { number: 'numbers', date: 'dates', time: 'times', category: 'text' };

export interface Fit {
  name: string;
  reading: Reading;
  filled: number;
  /** Cells that could be read the way the model expects. */
  read: number;
  /** Of the text values, the cells holding one the model never saw. */
  unseen?: number;
}

/** Whether a second file's columns hold the same kind of thing. A stop, or things to know. */
export function checkFit(fits: Fit[]): Notice[] {
  const wrong = fits.filter((f) => f.filled > 0 && f.read / f.filled < 0.5);
  if (wrong.length) {
    const f = wrong[0]!;
    return [{ stop: true, text: `“${f.name}” held ${READS[f.reading]} in the file the model learned from, but doesn’t here. Is it the right column?` }];
  }
  const out: Notice[] = [];
  const strange = fits.filter((f) => f.unseen && f.read > 0 && f.unseen / f.read >= 0.05);
  if (strange.length > 3) {
    out.push({ text: `${strange.length} columns hold values the model never saw while learning: ${list(strange.map((f) => f.name))}. Check that both files write them the same way; those guesses may be poor.` });
  }
  for (const f of fits) {
    const odd = f.filled - f.read;
    if (odd > 0) out.push({ text: `${plural(odd, 'value')} in “${f.name}” ${odd === 1 ? 'isn’t' : 'aren’t'} ${READS[f.reading]} and ${odd === 1 ? 'was' : 'were'} treated as blank.` });
    if (f.filled === 0) out.push({ text: `“${f.name}” is blank in every row here.` });
    if (strange.length <= 3 && strange.includes(f)) {
      out.push({ text: `${percent(f.unseen! / f.read)} of the rows have a value in “${f.name}” the model never saw while learning, so those guesses lean on the other columns.` });
    }
  }
  return out;
}
