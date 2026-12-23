/**
 * The investigation itself, given a way to run SQL. The page passes DuckDB in its worker; the
 * tests and the measurements pass DuckDB in Node, so both run exactly this code.
 */
import { quoteIdent } from '../filter/query';
import { asTable, keySummarySql, keyExpr, lookupSql } from '../match/sql';
import {
  dateEvidenceSql, numberEvidenceSql, ORDER, pipelineSql, rowCondition, spellingMaps, stepSql, maybeBlanks, sureBlanks,
  type DateSettings, type DayFirst, type Mark, type NumberSettings, type Question, type Step, type StepKind,
} from './clean';
import { canBeKey, findJoins, sketchSql, type JoinIdea, type JoinType, type KeyColumn, type Link } from './joins';
import { judgeColumn, type ColumnSample, type Kind } from './kinds';
import { unwrapSql } from './read';
import { judgeSubject, type SubjectGuess } from './subject';
import { BLANK_MAYBE, dateForm, SEPARATORS, type Separator } from './values';

export type Sql = (sql: string) => Promise<Record<string, unknown>[]>;

export interface ColumnCase {
  name: string;
  kind: Kind;
  why: string;
  filled: number;
  distinct: number;
}

export interface FileCase {
  /** Tables are named after it: `f1_raw` as read, `f1` cleaned. */
  n: number;
  path: string;
  /** Rows as read, and now. */
  rows: number;
  rowsNow: number;
  columns: ColumnCase[];
  guess: SubjectGuess;
  steps: Step[];
  questions: Question[];
  /** What was noticed while reading. */
  notes: string[];
}

export interface JoinCase {
  id: string;
  /** File numbers, and the key column of each. `a` has one row per key, except when many-to-many. */
  a: { file: number; column: number };
  b: { file: number; column: number };
  type: JoinType;
  strength: JoinIdea['strength'];
  link: Link;
  aRows: number;
  bRows: number;
  /** Rows with a partner on the other side. */
  aMatched: number;
  bMatched: number;
  /** Rows whose key is empty, on the `b` side. */
  bEmpty: number;
  /** Keys that repeat on the `a` side although nearly all are different. */
  aRepeats: number;
  /** The same on the `b` side of a one-to-one join. */
  bRepeats: number;
  orphans: string[];
  answer?: 'yes' | 'no';
}

const num = (v: unknown) => Number(v ?? 0);
const str = (v: unknown) => (v == null ? '' : String(v));
export const rawTable = (n: number) => `f${n}_raw`;
export const cleanTable = (n: number) => `f${n}`;

/** Copies a table that was just read (wrapped cells, or typed columns) into `f<n>_raw`: `r` and plain text `c0…`. */
export function rawSql(n: number, from: string, columns: { wrapped: number } | { typed: { name: string; type: string }[] }): string {
  const select =
    'wrapped' in columns
      ? `r::BIGINT AS r, ${Array.from({ length: columns.wrapped }, (_, i) => `nullif(${unwrapSql(`c${i}`)}, '') AS c${i}`).join(', ')}`
      : `row_number() OVER ()::BIGINT AS r, ${columns.typed.map(({ name, type }, i) => `nullif(${type === 'JSON' ? `${quoteIdent(name)} ->> '$'` : `${quoteIdent(name)}::VARCHAR`}, '') AS c${i}`).join(', ')}`;
  return `CREATE OR REPLACE TABLE ${rawTable(n)} AS SELECT ${select} FROM ${from}`;
}

async function sampleOf(sql: Sql, table: string, column: number): Promise<ColumnSample> {
  const c = `c${column}`;
  const rows = await sql(
    `WITH g AS (SELECT trim(${c}, ' \t\u00a0') AS v, count(*) AS n FROM ${table} WHERE ${c} IS NOT NULL GROUP BY 1 HAVING v <> ''), ` +
      `t AS (SELECT (SELECT count(*) FROM ${table}) AS total, count(*) AS d, coalesce(sum(n), 0) AS filled FROM g) ` +
      `SELECT v, n::BIGINT AS n, total::BIGINT AS total, d::BIGINT AS d, filled::BIGINT AS filled FROM t LEFT JOIN ` +
      `(SELECT * FROM ((SELECT v, n FROM g ORDER BY n DESC, v LIMIT 200) UNION (SELECT v, n FROM g ORDER BY hash(v) LIMIT 1300))) ON true ORDER BY n DESC, v`,
  );
  const first = rows[0]!;
  return {
    rows: num(first.total),
    filled: num(first.filled),
    distinct: num(first.d),
    values: rows.filter((r) => r.v != null).map((r) => ({ v: str(r.v), n: num(r.n) })),
  };
}

const step = (kind: StepKind, column: number | undefined, on: boolean, lossy: boolean, title: string, why: string, more: Partial<Step> = {}): Step => ({
  id: column === undefined ? kind : `${kind}-${column}`,
  kind, column, on, lossy, title, why, touched: 0, examples: [], ...more,
});

/** Works out what a file is, what its columns hold and what could be cleaned, then cleans it with the default steps. */
export async function investigateFile(sql: Sql, n: number, path: string, names: string[], notes: string[] = []): Promise<FileCase> {
  const raw = rawTable(n);
  const headerStep = step('header', undefined, true, false, 'Remove repeated header rows', 'These rows hold the column names again, as happens when exports are pasted together.', { names });
  const totalStep = step('total', undefined, false, true, 'Remove total rows', 'These rows say “Total” and add up the others, so they would be counted twice.');
  // Rows that aren't data shouldn't sway what a column seems to hold, whether or not they get removed.
  const odd = await sql(`SELECT r FROM ${raw} WHERE ${rowCondition(headerStep, names.length)} OR ${rowCondition(totalStep, names.length)} LIMIT 1000`);
  const data = odd.length ? `(SELECT * FROM ${raw} WHERE r NOT IN (${odd.map((x) => num(x.r)).join(', ')}))` : raw;
  const samples: ColumnSample[] = [];
  for (let j = 0; j < names.length; j++) samples.push(await sampleOf(sql, data, j));
  const columns: ColumnCase[] = names.map((name, j) => ({ name, ...judgeColumn(name, samples[j]!), filled: samples[j]!.filled, distinct: samples[j]!.distinct }));
  const kinds = columns.map((c) => c.kind);
  const file: FileCase = { n, path, rows: num((await sql(`SELECT count(*)::BIGINT AS n FROM ${raw}`))[0]!.n), rowsNow: 0, columns, guess: { sure: false, why: [] }, steps: [], questions: [], notes };
  const { steps } = file;

  if (odd.length) steps.push(headerStep, totalStep);
  columns.forEach((c, j) => {
    steps.push(step('trim', j, true, false, `Remove extra spaces in ${c.name}`, 'Spaces nobody can see make equal values look different.'));
    if (c.kind === 'empty') return;
    // When every value has been seen, there is no need to look again for the ones that aren't there.
    const seen = samples[j]!.values.length >= samples[j]!.distinct ? samples[j]!.values.map((x) => x.v.toLowerCase()) : undefined;
    if (!seen || seen.some((v) => sureBlanks(c.kind).includes(v))) steps.push(step('blank', j, true, false, `Empty the “no value” cells in ${c.name}`, 'These are ways of writing “nothing here”.'));
    if (maybeBlanks(c.kind).length && (!seen || seen.some((v) => maybeBlanks(c.kind).includes(v)))) {
      steps.push(step('blank-maybe', j, false, true, `Also empty words such as “none” in ${c.name}`, 'These often mean “nothing here”, but here they could be real answers.'));
    }
  });
  await measure(sql, file, ['header', 'total', 'trim', 'blank', 'blank-maybe']);

  for (let j = 0; j < columns.length; j++) {
    const kind = kinds[j]!;
    if (kind === 'date') await addDates(sql, file, j, samples[j]!);
    else if (kind === 'money' || kind === 'number') await addNumbers(sql, file, j);
    else if (kind === 'category' || kind === 'country') await addSpellings(sql, file, j);
  }
  hintDates(file);
  file.steps.push(step('duplicates', undefined, false, true, 'Remove repeated rows', 'Every cell of these rows is the same as in an earlier row.'));
  await measure(sql, file, ['date', 'number', 'spelling', 'country', 'typo', 'duplicates']);
  await apply(sql, file);
  await reguess(sql, file);
  return file;
}

/** The subject depends on which column numbers the rows, so it is judged on the cleaned table. */
async function reguess(sql: Sql, file: FileCase): Promise<void> {
  const [counts] = await sql(`SELECT count(*)::BIGINT AS n, ${file.columns.map((_, j) => `count(DISTINCT c${j})::BIGINT AS d${j}, count(c${j})::BIGINT AS f${j}`).join(', ')} FROM (SELECT DISTINCT ${cols(file)} FROM ${cleanTable(file.n)})`);
  file.guess = judgeSubject(
    file.path,
    file.columns.map((c, j) => ({ name: c.name, kind: c.kind, unique: num(counts![`f${j}`]) > 0.9 * num(counts!.n) && num(counts![`d${j}`]) >= 0.99 * num(counts![`f${j}`]) })),
  );
}

const cols = (file: FileCase) => file.columns.map((_, j) => `c${j}`).join(', ');
const kindsOf = (file: FileCase) => file.columns.map((c) => c.kind);

/** Counts what the steps of these kinds change, with examples; steps that change nothing are dropped the first time. */
export async function measure(sql: Sql, file: FileCase, stages: StepKind[], drop = true): Promise<void> {
  const kinds = kindsOf(file);
  const raw = rawTable(file.n);
  for (const stage of ORDER.filter((s) => stages.includes(s))) {
    const here = file.steps.filter((s) => s.kind === stage);
    if (!here.length) continue;
    const before = pipelineSql(raw, file.steps, kinds, stage);
    if (stage === 'header' || stage === 'total') {
      const [row] = await sql(`SELECT count(*) FILTER (WHERE ${rowCondition(here[0]!, kinds.length)})::BIGINT AS n FROM (${before})`);
      here[0]!.touched = num(row!.n);
      if (stage === 'total' && here[0]!.touched) {
        const shown = await sql(`SELECT concat_ws(' · ', ${cols(file)}) AS v FROM (${before}) WHERE ${rowCondition(here[0]!, kinds.length)} LIMIT 3`);
        here[0]!.examples = shown.map((x) => ({ before: str(x.v), after: '(row removed)' }));
      }
    } else if (stage === 'duplicates') {
      const [row] = await sql(`WITH b AS (${before}) SELECT count(*)::BIGINT AS n, (SELECT count(*) FROM (SELECT DISTINCT ${cols(file)} FROM b))::BIGINT AS d FROM b`);
      here[0]!.touched = num(row!.n) - num(row!.d);
      if (here[0]!.touched) {
        const shown = await sql(`SELECT concat_ws(' · ', ${cols(file)}) AS v, count(*)::BIGINT AS n FROM (${before}) GROUP BY ${cols(file)} HAVING count(*) > 1 ORDER BY n DESC, v LIMIT 3`);
        here[0]!.examples = shown.map((x) => ({ before: str(x.v), after: `kept once, ${num(x.n) - 1} removed` }));
      }
    } else {
      const changed = (s: Step) => `(${stepSql(s, `c${s.column}`, kinds[s.column!]!)}) IS DISTINCT FROM c${s.column}`;
      const [row] = await sql(`SELECT ${here.map((s, i) => `count(*) FILTER (WHERE ${changed(s)})::BIGINT AS n${i}`).join(', ')} FROM (${before})`);
      for (const [i, s] of here.entries()) {
        s.touched = num(row![`n${i}`]);
        if (!s.touched) {
          s.examples = [];
          continue;
        }
        const shown = await sql(
          `SELECT before, after FROM (SELECT c${s.column} AS before, ${stepSql(s, `c${s.column}`, kinds[s.column!]!)} AS after, count(*) AS n FROM (${before}) WHERE ${changed(s)} GROUP BY 1, 2) ORDER BY n DESC, length(before), before LIMIT 4`,
        );
        s.examples = shown.map((x) => ({ before: str(x.before), after: x.after == null ? '(empty)' : str(x.after) }));
      }
    }
  }
  if (drop) file.steps = file.steps.filter((s) => s.touched > 0 || !stages.includes(s.kind) || file.questions.some((q) => q.stepId === s.id));
}

/** Rebuilds the cleaned table from the switched-on steps. */
export async function apply(sql: Sql, file: FileCase): Promise<void> {
  await sql(`CREATE OR REPLACE TABLE ${cleanTable(file.n)} AS SELECT * FROM (${pipelineSql(rawTable(file.n), file.steps, kindsOf(file))}) ORDER BY r`);
  const [row] = await sql(`SELECT count(*)::BIGINT AS n FROM ${cleanTable(file.n)}`);
  file.rowsNow = num(row!.n);
}

/** After a switch or an answer changed: recount (earlier steps change what later ones see) and rebuild. */
export async function recount(sql: Sql, file: FileCase): Promise<void> {
  await measure(sql, file, ORDER, false);
  await apply(sql, file);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const PATTERN: Record<Separator, string> = { '/': '03/04/2025', '.': '03.04.2025', '-': '03-04-2025' };

async function addDates(sql: Sql, file: FileCase, j: number, sample: ColumnSample): Promise<void> {
  const name = file.columns[j]!.name;
  const [e] = await sql(dateEvidenceSql(`c${j}`, `(${pipelineSql(rawTable(file.n), file.steps, kindsOf(file), 'date')})`));
  const settings: DateSettings = { order: {}, years: e!.lo == null ? undefined : [num(e!.lo), num(e!.hi)] };
  const reasons: string[] = [];
  const questions: Question[] = [];
  SEPARATORS.forEach((sep, i) => {
    const [day, month, unclear] = [num(e![`day${i}`]), num(e![`month${i}`]), num(e![`unclear${i}`])];
    if (!day && !month && !unclear) return;
    const oneSided = (day === 0) !== (month === 0) && (day + month) / (day + month + unclear) >= 0.1;
    settings.order[sep] = oneSided ? (day ? 'day' : 'month') : 'leave';
    if (oneSided) {
      reasons.push(`Dates like ${PATTERN[sep]} are read ${day ? 'day' : 'month'} first, because ${plural(day + month, 'of them', 'of them')} can only be that way round and none the other.`);
    } else if (unclear) {
      const shown = str(e![`sample${i}`]) || PATTERN[sep];
      questions.push({
        id: `date-${j}-${sep}`, stepId: `date-${j}`, column: j,
        text: `In ${name}, does ${shown} start with the day or the month?`,
        detail: day && month
          ? `${plural(day, 'date')} can only start with the day and ${month.toLocaleString('en')} only with the month, so the file mixes both. ${plural(unclear, 'date')} could be either.`
          : `${plural(unclear, 'date')} could be either, and nothing in the column settles it.`,
        options: [{ value: 'day', label: 'Day first' }, { value: 'month', label: 'Month first' }, { value: 'leave', label: 'Leave them as they are' }],
      });
    }
  });
  const forms = new Set(sample.values.map(({ v }) => dateForm(v)).filter(Boolean));
  const mixed = forms.size > 1;
  if (!mixed && forms.has('iso') && !/\d:\d/.test(sample.values[0]?.v ?? '')) return;
  file.questions.push(...questions);
  file.steps.push(
    step('date', j, mixed, false, `Write the dates in ${name} one way (2025-01-31)`,
      [mixed ? 'This column writes its dates in more than one way.' : 'All its dates are written the same way already, so this is only if you prefer year-month-day, which sorts correctly.', ...reasons].join(' '),
      { dates: settings }),
  );
}

/** Another date column in the same file that settles day or month is a hint, never an answer. */
function hintDates(file: FileCase): void {
  for (const q of file.questions) {
    const sep = q.id.slice(-1) as Separator;
    const other = file.steps.find((s) => s.kind === 'date' && s.column !== q.column && s.dates?.order[sep] && s.dates.order[sep] !== 'leave');
    if (other) q.detail += ` In ${file.columns[other.column!]!.name}, they start with the ${other.dates!.order[sep]}.`;
  }
}

async function addNumbers(sql: Sql, file: FileCase, j: number): Promise<void> {
  const name = file.columns[j]!.name;
  const [e] = await sql(numberEvidenceSql(`c${j}`, `(${pipelineSql(rawTable(file.n), file.steps, kindsOf(file), 'number')})`));
  const n = (k: string) => num(e![k]);
  const reasons: string[] = [];
  let comma: Mark = 'leave';
  let ask = false;
  if (n('comma_decimal') && !n('comma_thousands') && !n('dot_decimal')) (comma = 'decimal'), reasons.push('Its commas are decimal commas: 12,50 is twelve and a half.');
  else if (!n('comma_decimal') && (n('comma_thousands') || n('dot_decimal'))) comma = 'thousands';
  else if (!n('comma_decimal') && n('comma_unclear') >= 3) (comma = 'thousands'), reasons.push('Every comma is followed by exactly three digits, so they are read as thousands: 1,234 is one thousand two hundred and thirty-four.');
  else if (n('comma_unclear')) ask = true;
  const dot: Mark = n('dot_thousands') && !n('dot_decimal') ? 'thousands' : 'decimal';
  if (n('comma_decimal') && comma !== 'decimal') reasons.push('Commas and dots are both used for decimals, so each number is read by its own shape.');
  if (dot === 'thousands') reasons.push('Its dots separate thousands.');
  const settings: NumberSettings = { comma, dot };
  const currencies = str(e!.currencies).replace(/[[\]'\s]/g, '').split(',').filter(Boolean);
  const several = currencies.length > 1;
  if (currencies.length === 1) reasons.push(`${n('with_currency') === n('numbers') ? 'Every' : 'Some'} amount carries “${currencies[0]}”, which is taken off so the column can be added up. The report keeps a note of it.`);
  if (several) reasons.push(`Careful: it holds more than one currency (${currencies.join(', ')}), and taking the signs off loses which is which. So this is off.`);
  file.steps.push(step('number', j, !several, several, `Turn ${name} into plain numbers (1234.50)`, [`These are numbers written as text.`, ...reasons].join(' '), { numbers: settings }));
  if (ask) {
    file.questions.push({
      id: `number-${j}`, stepId: `number-${j}`, column: j,
      text: `In ${name}, is ${str(e!.sample)} a big number or one with decimals?`,
      detail: `${plural(n('comma_unclear'), 'number')} could be either, and the rest of the column doesn’t settle it.`,
      options: [{ value: 'thousands', label: 'The comma marks thousands' }, { value: 'decimal', label: 'The comma is a decimal comma' }, { value: 'leave', label: 'Leave them as they are' }],
    });
  }
}

async function addSpellings(sql: Sql, file: FileCase, j: number): Promise<void> {
  const { name, kind } = file.columns[j]!;
  const values = await sql(`SELECT c${j} AS v, count(*)::BIGINT AS n FROM (${pipelineSql(rawTable(file.n), file.steps, kindsOf(file), 'spelling')}) WHERE c${j} IS NOT NULL GROUP BY 1 ORDER BY n DESC, v LIMIT 1001`);
  if (values.length > 1000) return;
  const blank = new Set(BLANK_MAYBE);
  const maps = spellingMaps(values.map((x) => ({ v: str(x.v), n: num(x.n) })).filter((x) => !blank.has(x.v.toLowerCase())), kind === 'country');
  const say = (map: Record<string, string>) => {
    const [from, to] = Object.entries(map)[0] ?? ['', ''];
    return `“${from}” → “${to}”`;
  };
  if (Object.keys(maps.spelling).length)
    file.steps.push(step('spelling', j, true, false, `Use one spelling per ${name}`, 'The same words appear with different capitals, dashes or dots. The most used spelling is kept.', { map: maps.spelling }));
  if (Object.keys(maps.country).length)
    file.steps.push(step('country', j, false, false, `Use one name per country in ${name}`, `Some countries appear both as a name and as a code or another name, such as ${say(maps.country)}.`, { map: maps.country }));
  if (Object.keys(maps.typo).length)
    file.steps.push(step('typo', j, false, true, `Correct likely typing slips in ${name}`, 'These are one letter away from a much more common value. They could still be different things, so look before switching this on.', { map: maps.typo }));
}

/** Records an answer; answering switches the step on. */
export function answer(file: FileCase, questionId: string, value: string): void {
  const q = file.questions.find((x) => x.id === questionId)!;
  const s = file.steps.find((x) => x.id === q.stepId)!;
  q.answer = value;
  if (s.dates) s.dates.order[q.id.slice(-1) as Separator] = value as DayFirst;
  if (s.numbers) s.numbers.comma = value as Mark;
  if (value !== 'leave') s.on = true;
}

// ── Joins ────────────────────────────────────────────────────────────────────

/** Looks at every cleaned file for columns that join, and counts what each join would match. */
export async function investigateJoins(sql: Sql, files: FileCase[], before: JoinCase[] = []): Promise<JoinCase[]> {
  const keys: KeyColumn[] = [];
  for (const f of files) {
    const table = cleanTable(f.n);
    const [d] = await sql(`SELECT count(*)::BIGINT AS n FROM (SELECT DISTINCT ${cols(f)} FROM ${table})`);
    const copies = f.rowsNow - num(d!.n);
    for (const [j, c] of f.columns.entries()) {
      if (!canBeKey(c.kind, c.distinct)) continue;
      const [s] = await sql(sketchSql(table, j));
      keys.push({
        file: f.n, path: f.path, column: j, name: c.name, kind: c.kind, copies,
        filled: num(s!.filled), distinct: num(s!.distinct_keys), ints: num(s!.ints), min: num(s!.lo), max: num(s!.hi),
        sketch: str(s!.sketch).split(',').filter(Boolean).map(Number).sort((x, y) => x - y),
      });
    }
  }
  const out: JoinCase[] = [];
  for (const idea of findJoins(keys)) {
    const { a, b, type, strength, link } = idea;
    const id = `${a.file}.${a.column}-${b.file}.${b.column}`;
    await sql(`CREATE OR REPLACE TEMP VIEW a AS SELECT * FROM ${cleanTable(a.file)}`);
    await sql(`CREATE OR REPLACE TEMP VIEW b AS SELECT * FROM ${cleanTable(b.file)}`);
    const pair = [{ a: `c${a.column}`, b: `c${b.column}` }];
    const [s] = await sql(keySummarySql(pair, true));
    const lost = await sql(
      `SELECT DISTINCT b.c${b.column} AS v FROM b WHERE ${keyExpr('b', `c${b.column}`, true)} NOT IN (SELECT k FROM (SELECT ${keyExpr('a', `c${a.column}`, true)} AS k FROM a) WHERE k IS NOT NULL) ORDER BY v LIMIT 3`,
    );
    out.push({
      id, a: { file: a.file, column: a.column }, b: { file: b.file, column: b.column }, type, strength, link,
      aRows: num(s!.a_rows), bRows: num(s!.b_rows), aMatched: num(s!.a_matched), bMatched: num(s!.b_matched),
      bEmpty: num(s!.b_rows) - b.filled, aRepeats: type === 'many-to-many' ? 0 : num(s!.a_dup_keys), bRepeats: type === 'one-to-one' ? num(s!.b_dup_keys) : 0,
      orphans: lost.map((x) => str(x.v)), answer: before.find((j) => j.id === id)?.answer,
    });
  }
  return out;
}

export interface JoinedStep {
  file: number;
  /** The accepted join it came in by, or why it was left out. */
  join?: string;
  skipped?: string;
}

/** The file to start from: the one whose rows point at others and that nothing points into. */
export function startFile(joins: JoinCase[], files: FileCase[]): number | undefined {
  const yes = joins.filter((j) => j.answer === 'yes');
  const inJoins = files.filter((f) => yes.some((j) => j.a.file === f.n || j.b.file === f.n));
  const points = (n: number) => yes.filter((j) => j.b.file === n).length - yes.filter((j) => j.a.file === n && j.type !== 'one-to-one').length * 2;
  return inJoins.sort((x, y) => points(y.n) - points(x.n) || y.rowsNow - x.rowsNow)[0]?.n;
}

/** The names a cleaned file's columns have in downloads. */
export const namedSelect = (f: FileCase) => `SELECT ${f.columns.map((c, j) => `c${j} AS ${quoteIdent(c.name)}`).join(', ')} FROM ${cleanTable(f.n)}`;

export const shortName = (path: string) => path.replace(/^.*\//, '').replace(/\.(csv|tsv|txt|xlsx|xlsm|parquet|pq|json|jsonl|ndjson)(?= › |$)/i, '');

/**
 * Builds the `joined` table: every row of the starting file once, with the columns of every file
 * reached through accepted joins. A file with several rows per key is left out rather than
 * multiplying rows, unless it is the one many-to-many join the person accepted from the start file.
 */
export async function buildJoined(sql: Sql, files: FileCase[], joins: JoinCase[], start: number): Promise<{ steps: JoinedStep[]; rows: number }> {
  const byN = new Map(files.map((f) => [f.n, f]));
  const yes = joins.filter((j) => j.answer === 'yes');
  const first = byN.get(start)!;
  await sql(`CREATE OR REPLACE TEMP TABLE joined AS SELECT r AS __r, ${first.columns.map((c, j) => `c${j} AS ${quoteIdent(c.name)}`).join(', ')} FROM ${cleanTable(start)} ORDER BY r`);
  /** Where each file's columns ended up in the joined table. */
  const where = new Map<number, string[]>([[start, first.columns.map((c) => c.name)]]);
  const steps: JoinedStep[] = [{ file: start }];
  const queue = [start];
  const taken = new Set(['__r', ...first.columns.map((c) => c.name.toLowerCase())]);
  while (queue.length) {
    const here = queue.shift()!;
    for (const j of yes) {
      const forward = j.b.file === here;
      if (!forward && j.a.file !== here) continue;
      const [from, to] = forward ? [j.b, j.a] : [j.a, j.b];
      if (where.has(to.file)) continue;
      const other = byN.get(to.file)!;
      const many = j.type === 'many-to-many' || (!forward && j.type === 'one-to-many');
      if (many && !(j.type === 'many-to-many' && here === start)) {
        if (!steps.some((s) => s.file === to.file)) steps.push({ file: to.file, skipped: `it has several rows per ${byN.get(from.file)!.columns[from.column]!.name}, which would repeat rows` });
        continue;
      }
      const names = other.columns.map((c, k) => {
        if (k === to.column) return '';
        let name = c.name;
        if (taken.has(name.toLowerCase())) name = `${c.name} (${shortName(other.path)})`;
        for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${c.name} (${shortName(other.path)} ${i})`;
        taken.add(name.toLowerCase());
        return name;
      });
      const key = where.get(here)![from.column]!;
      names[to.column] = key;
      await sql(`CREATE OR REPLACE TEMP VIEW a AS SELECT * FROM joined`);
      await sql(`CREATE OR REPLACE TEMP VIEW b AS SELECT ${other.columns.map((_, k) => `c${k} AS ${k === to.column ? '__key' : quoteIdent(names[k]!)}`).join(', ')} FROM ${cleanTable(to.file)} ORDER BY r`);
      const query = lookupSql({ keys: [{ a: key, b: '__key' }], bring: names.filter((_, k) => k !== to.column), clean: true, repeat: many, bName: 'b' });
      await sql(asTable(query, 'joined_next'));
      await sql(`DROP VIEW a; DROP VIEW b; DROP TABLE joined; ALTER TABLE joined_next RENAME TO joined`);
      where.set(to.file, names);
      const at = steps.findIndex((s) => s.file === to.file);
      if (at >= 0) steps.splice(at, 1);
      steps.push({ file: to.file, join: j.id });
      queue.push(to.file);
    }
  }
  const [row] = await sql(`SELECT count(*)::BIGINT AS n FROM joined`);
  return { steps, rows: num(row!.n) };
}
