/**
 * What the page and the report say, built from measured facts. No sentence here is written by a
 * model: each has blanks that the investigation fills in.
 */
import type { FileCase, JoinCase, JoinedStep } from './investigate';
import type { Step } from './clean';
import type { ReadTable } from './read';
import { list } from './subject';

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const percent = (part: number, whole: number) => {
  if (!whole) return '0%';
  const p = (100 * part) / whole;
  return part === whole ? '100%' : p > 99 ? 'over 99%' : p > 0 && p < 1 ? 'under 1%' : `${Math.round(p)}%`;
};

/** What was noticed while reading the file, before any cleaning. */
export function readNotes(read: Pick<ReadTable, 'preamble' | 'headerRow' | 'blankLines' | 'shortRows' | 'longRows' | 'delimiter'>): string[] {
  const notes: string[] = [];
  if (read.headerRow === -1) notes.push('The first row already holds data, so the columns are called Column 1, Column 2 and so on.');
  if (read.blankLines) notes.push(`${count(read.blankLines, 'empty line was', 'empty lines were')} left out.`);
  if (read.shortRows) notes.push(`${count(read.shortRows, 'row has', 'rows have')} fewer cells than the header; the missing ones are empty.`);
  if (read.longRows) notes.push(`${count(read.longRows, 'row has', 'rows have')} more cells than the header, often from a comma inside a value that isn’t in quotes. From that value on, those rows sit one column too far right; check them. The extra cells are kept in columns of their own.`);
  return notes;
}

export function aboutFile(f: FileCase): string {
  const { guess } = f;
  if (!guess.subject) return `I can’t tell what this file is about: ${guess.why[0]}.`;
  return `${guess.sure ? 'This looks like' : 'This might be'} ${guess.subject}: ${list(guess.why)}.`;
}

export const stepCount = (s: Step) => {
  if (s.kind === 'header' || s.kind === 'total' || s.kind === 'duplicates') return count(s.touched, 'row');
  return count(s.touched, 'cell');
};

const names = (f: FileCase, short: (path: string) => string) => short(f.path);

export function aboutJoin(j: JoinCase, files: FileCase[], short: (path: string) => string): { title: string; facts: string[]; why: string } {
  const [a, b] = [files.find((f) => f.n === j.a.file)!, files.find((f) => f.n === j.b.file)!];
  const [ka, kb] = [a.columns[j.a.column]!.name, b.columns[j.b.column]!.name];
  const [na, nb] = [names(a, short), names(b, short)];
  const facts: string[] = [];
  const filledB = j.bRows - j.bEmpty;
  facts.push(`${count(j.bMatched, `row of ${nb} finds`, `rows of ${nb} find`)} a match in ${na} (${percent(j.bMatched, j.bRows)} of ${j.bRows.toLocaleString('en')}).`);
  if (filledB - j.bMatched > 0) facts.push(`${count(filledB - j.bMatched, 'row points', 'rows point')} at a ${ka} that isn’t in ${na}${j.orphans.length ? `, such as ${list(j.orphans.map((o) => `“${o}”`))}` : ''}.`);
  if (j.bEmpty > 0) facts.push(`${count(j.bEmpty, `row of ${nb} has`, `rows of ${nb} have`)} no ${kb}.`);
  if (j.aRows - j.aMatched > 0) facts.push(`${count(j.aRows - j.aMatched, `row of ${na} is`, `rows of ${na} are`)} never used by ${nb}.`);
  if (j.type === 'one-to-many') facts.push(`One to many: each ${ka} appears once in ${na} and can appear many times in ${nb}.`);
  if (j.type === 'one-to-one') facts.push(j.aRepeats || j.bRepeats ? 'One to one, apart from a few repeated rows.' : 'One to one: each value appears once on both sides.');
  if (j.type === 'many-to-many') facts.push('Many to many: values repeat on both sides, so joining these makes a row for every combination. Check that this is what you want.');
  if (j.aRepeats) facts.push(`${count(j.aRepeats, `value of ${ka} repeats`, `values of ${ka} repeat`)} in ${na}; the first row is used.`);
  if (j.bRepeats) facts.push(`${count(j.bRepeats, `value of ${kb} repeats`, `values of ${kb} repeat`)} in ${nb}.`);
  const why =
    j.link === 'same'
      ? 'The values overlap and the names point at the same thing.'
      : j.link === 'differ'
        ? 'The names differ, but the values overlap far more than chance would give.'
        : 'The values overlap more than chance would give. The names don’t say.';
  return { title: `${na} · ${ka}  =  ${nb} · ${kb}`, facts, why };
}

export function aboutJoined(steps: JoinedStep[], rows: number, files: FileCase[], short: (path: string) => string): string {
  const nameOf = (n: number) => short(files.find((f) => f.n === n)!.path);
  const added = steps.filter((s) => s.join).map((s) => nameOf(s.file));
  const left = steps.filter((s) => s.skipped);
  return [
    `${count(rows, 'row')}: every row of ${nameOf(steps[0]!.file)}${added.length ? `, with the columns of ${list(added)}` : ''}.`,
    ...left.map((s) => `${nameOf(s.file)} is left out: ${s.skipped}.`),
  ].join(' ');
}
