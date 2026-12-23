/**
 * Cleaning steps. Each is a suggestion with a switch, and each is SQL over a table of plain text
 * (`r`, `c0`, `c1`…), so turning one off simply leaves it out. Nothing here runs SQL or reads
 * files. Steps run in a fixed order: rows that aren't data, spaces, blank-like values, dates and
 * numbers, spellings, then repeated rows.
 */
import { quoteText } from '../filter/query';
import type { Kind } from './kinds';
import { BLANK_MAYBE, BLANK_SURE, CURRENCY, countryOf, DATE_FORMS, NUMBER_RE, numericDate, SEPARATORS, type Separator } from './values';

export type StepKind = 'header' | 'total' | 'trim' | 'blank' | 'blank-maybe' | 'date' | 'number' | 'spelling' | 'country' | 'typo' | 'duplicates';
export const ORDER: StepKind[] = ['header', 'total', 'trim', 'blank', 'blank-maybe', 'date', 'number', 'spelling', 'country', 'typo', 'duplicates'];

export type DayFirst = 'day' | 'month' | 'leave';
export type Mark = 'decimal' | 'thousands' | 'leave';

export interface Step {
  id: string;
  kind: StepKind;
  /** The column it changes, or undefined for a step that removes rows. */
  column?: number;
  on: boolean;
  /** Something is lost that can't be got back from the cleaned file. */
  lossy: boolean;
  title: string;
  why: string;
  /** What this step leaves alone, if worth saying. */
  note?: string;
  dates?: DateSettings;
  numbers?: NumberSettings;
  /** Spelling → the spelling it becomes. */
  map?: Record<string, string>;
  names?: string[];
  /** Cells changed, or rows removed; filled in by measuring. */
  touched: number;
  examples: { before: string; after: string }[];
}

/** Something only the person can answer. */
export interface Question {
  id: string;
  stepId: string;
  column: number;
  text: string;
  detail: string;
  options: { value: string; label: string }[];
  /** Undefined until the person has answered; the cells stay as they are meanwhile. */
  answer?: string;
}

export interface DateSettings {
  /** How to read 03/04/2025, for each separator found in the column. */
  order: Partial<Record<Separator, DayFirst>>;
  /** The years the four-digit dates cover, to place two-digit years. */
  years?: [number, number];
}

export interface NumberSettings {
  /** What the comma in 1,234 and the dot in 1.234 are. */
  comma: Mark;
  dot: Mark;
}

const SPACE = '\\s\\x{00A0}\\x{2000}-\\x{200B}\\x{202F}\\x{3000}\\x{FEFF}';
const re = (pattern: string) => quoteText(pattern);
/** Uses a value several times without writing its expression several times. */
const bind = (value: string, name: string, body: string) => `list_transform([${value}], ${name} -> ${body})[1]`;

export function trimSql(x: string, squeeze: boolean): string {
  const ends = `regexp_replace(${x}, ${re(`^[${SPACE}]+|[${SPACE}]+$`)}, '', 'g')`;
  return `nullif(${squeeze ? `regexp_replace(${ends}, ${re('[ \\x{00A0}]{2,}')}, ' ', 'g')` : ends}, '')`;
}

const inList = (x: string, list: string[]) => `lower(trim(${x})) IN (${list.map(quoteText).join(', ')})`;

export function blankSql(x: string, list: string[]): string {
  return `CASE WHEN ${inList(x, list)} THEN NULL ELSE ${x} END`;
}

/** The time after a date as " 14:30", nothing for midnight, and NULL if it makes no sense. */
const timeOf = (t: string) =>
  `CASE WHEN ${t} = '' THEN '' ELSE ${bind(
    `CASE WHEN regexp_matches(${t}, '(?i)[ap]\\.?m') THEN ${bind(
      `replace(upper(trim(${t})), '.', '')`, 'p',
      `CASE WHEN regexp_matches(p, ':\\d\\d:') THEN strftime(try_strptime(p, ['%I:%M:%S %p', '%I:%M:%S%p']), '%H:%M:%S') ELSE strftime(try_strptime(p, ['%I:%M %p', '%I:%M%p']), '%H:%M') END`,
    )} ELSE regexp_replace(ltrim(${t}, 'T '), '^(\\d):', '0\\1:') END`,
    'h',
    `CASE WHEN regexp_full_match(h, '00:00(:00(\\.0+)?)?(Z|\\+00:?00)?') THEN '' ELSE ' ' || h END`,
  )} END`;
const isoOf = (y: string, m: string, d: string, time?: string) =>
  `TRY_CAST(${y} || '-' || lpad(${m}, 2, '0') || '-' || lpad(${d}, 2, '0') AS DATE)::VARCHAR${time ? ` || ${timeOf(time)}` : ''}`;
const monthOf = (name: string) => `(((strpos('janfebmaraprmayjunjulaugsepoctnovdec', lower(left(${name}, 3))) + 2) // 3)::INTEGER)::VARCHAR`;

export function dateSql(x: string, s: DateSettings): string {
  const g = (list: string, n: number) => `${list}[${n}]`;
  const groups = (pattern: string, n: number, v = 'v') => `regexp_extract(${v}, ${re(`(?i)${pattern}`)}, [${Array.from({ length: n }, (_, i) => `'g${i + 1}'`).join(', ')}])`;
  const pick = (pattern: string, n: number, body: (get: (i: number) => string) => string) =>
    `WHEN regexp_matches(v, ${re(`(?i)${pattern}`)}) THEN ${bind(groups(pattern, n), 'g', body((i) => g('g', 0).replace('[0]', `['g${i}']`)))}`;
  const century = (yy: string) => {
    if (!s.years) return 'NULL';
    const fits = (c: number) => `${c} + TRY_CAST(${yy} AS INTEGER) BETWEEN ${s.years![0] - 5} AND ${s.years![1] + 5}`;
    return `CASE WHEN ${fits(2000)} AND NOT (${fits(1900)}) THEN '20' || ${yy} WHEN ${fits(1900)} AND NOT (${fits(2000)}) THEN '19' || ${yy} END`;
  };
  const F = DATE_FORMS;
  const whens = [
    pick(F.iso.re, 7, (n) => isoOf(n(1), n(2), n(3), n(4))),
    pick(F.ymd.re, 7, (n) => isoOf(n(1), n(2), n(3), n(4))),
    pick(F.dmon.re, 7, (n) => isoOf(n(7), monthOf(n(6)), n(3))),
    pick(F.mond.re, 6, (n) => isoOf(n(6), monthOf(n(3)), n(4))),
    pick(F.dmonyy.re, 3, (n) => isoOf(century(n(3)), monthOf(n(2)), n(1))),
  ];
  for (const sep of SEPARATORS) {
    for (const years of [4, 2] as const) {
      whens.push(
        pick(numericDate(sep, years), 7, (n) => {
          const y = years === 4 ? n(3) : century(n(3));
          const [a, b] = [`TRY_CAST(${n(1)} AS INTEGER)`, `TRY_CAST(${n(2)} AS INTEGER)`];
          const dayFirst = isoOf(y, n(2), n(1), n(4));
          const monthFirst = isoOf(y, n(1), n(2), n(4));
          const order = s.order[sep] ?? 'leave';
          const unclear = order === 'day' ? dayFirst : order === 'month' ? monthFirst : `CASE WHEN ${a} = ${b} THEN ${dayFirst} END`;
          return `CASE WHEN ${a} > 12 THEN ${dayFirst} WHEN ${b} > 12 THEN ${monthFirst} ELSE ${unclear} END`;
        }),
      );
    }
  }
  return bind(x, 'v', `coalesce(CASE ${whens.join(' ')} END, v)`);
}

/** Counts that decide how a column's 03/04/2025 dates are to be read. One row. */
export function dateEvidenceSql(x: string, from: string): string {
  const parts = SEPARATORS.flatMap((sep, i) => {
    const pattern = numericDate(sep, 4).replace('\\d{4}', '\\d{2}|\\d{4}');
    const part = (n: number) => `TRY_CAST(regexp_extract(v, ${re(`(?i)${pattern}`)}, ${n}) AS INTEGER)`;
    return [
      `count(*) FILTER (WHERE ${part(1)} > 12)::BIGINT AS day${i}`,
      `count(*) FILTER (WHERE ${part(2)} > 12)::BIGINT AS month${i}`,
      `count(*) FILTER (WHERE ${part(1)} <= 12 AND ${part(2)} <= 12 AND ${part(1)} <> ${part(2)})::BIGINT AS unclear${i}`,
      `any_value(v) FILTER (WHERE ${part(1)} <= 12 AND ${part(2)} <= 12 AND ${part(1)} <> ${part(2)}) AS sample${i}`,
    ];
  });
  const year = `TRY_CAST(coalesce(nullif(regexp_extract(v, '^((19|20)\\d\\d)[-/.]', 1), ''), nullif(regexp_extract(v, '[-/. ,]((19|20)\\d\\d)( .*)?$', 1), '')) AS INTEGER)`;
  return `SELECT ${parts.join(', ')}, min(${year})::BIGINT AS lo, max(${year})::BIGINT AS hi, count(*) FILTER (WHERE regexp_matches(v, '^\\d{4}-\\d{2}-\\d{2}$'))::BIGINT AS iso, count(*) FILTER (WHERE v IS NOT NULL)::BIGINT AS filled FROM (SELECT ${x} AS v FROM ${from})`;
}

const digitsOf = (v: string) => `regexp_replace(regexp_extract(${v}, ${re(`(?i)${NUMBER_RE}`)}, 5), ${re("[ '’\\x{00A0}\\x{2009}\\x{202F}]")}, '', 'g')`;
const GROUPS = (sep: string) => `^\\d{1,3}(${sep}\\d{3})+$`;

export function numberSql(x: string, s: NumberSettings): string {
  // d: the digits with spaces and apostrophes gone. Each case decides which mark is the decimal one.
  const single = (mark: ',' | '.', role: Mark) => {
    const at = mark === ',' ? ',' : '\\.';
    const decimal = `replace(d, '${mark}', '.')`;
    const whole = `replace(d, '${mark}', '')`;
    return (
      `WHEN regexp_full_match(d, '\\d{1,3}(${at}\\d{3}){2,}') THEN ${whole} ` +
      `WHEN regexp_full_match(d, '\\d{1,3}${at}\\d{3}') THEN ${role === 'decimal' ? decimal : role === 'thousands' ? whole : 'NULL'} ` +
      `WHEN regexp_full_match(d, '\\d+${at}\\d+') THEN ${decimal} `
    );
  };
  const value =
    `CASE WHEN regexp_full_match(d, '\\d+') THEN d ` +
    `WHEN regexp_full_match(d, '\\d{1,3}(,\\d{3})+\\.\\d+') THEN replace(d, ',', '') ` +
    `WHEN regexp_full_match(d, '\\d{1,3}(\\.\\d{3})+,\\d+') THEN replace(replace(d, '.', ''), ',', '.') ` +
    single(',', s.comma) + single('.', s.dot) + 'END';
  const negative = `(starts_with(v, '(') OR contains(v, '-'))`;
  const plain = s.dot === 'thousands' ? `regexp_full_match(v, '-?\\d+(\\.(\\d{1,2}|\\d{4,}))?')` : `regexp_full_match(v, '-?\\d+(\\.\\d+)?')`;
  return bind(
    x,
    'v',
    `CASE WHEN v IS NULL OR ${plain} OR NOT regexp_matches(v, ${re(`(?i)${NUMBER_RE}`)}) THEN v ELSE coalesce(CASE WHEN ${negative} THEN '-' ELSE '' END || ${bind(digitsOf('v'), 'd', value)}, v) END`,
  );
}

/** Counts that decide what a column's commas and dots are. One row. */
export function numberEvidenceSql(x: string, from: string): string {
  const count = (test: string, as: string) => `count(*) FILTER (WHERE ${test})::BIGINT AS ${as}`;
  return (
    `SELECT ${[
      count(`regexp_full_match(d, '\\d+,(\\d{1,2}|\\d{4,})') OR regexp_full_match(d, '\\d{1,3}(\\.\\d{3})+,\\d+')`, 'comma_decimal'),
      count(`regexp_full_match(d, '\\d{1,3}(,\\d{3})+\\.\\d+') OR regexp_matches(d, '${GROUPS(',')}') AND regexp_matches(d, ',.*,')`, 'comma_thousands'),
      count(`regexp_full_match(d, '\\d+\\.(\\d{1,2}|\\d{4,})') OR regexp_full_match(d, '\\d{1,3}(,\\d{3})+\\.\\d+')`, 'dot_decimal'),
      count(`regexp_full_match(d, '\\d{1,3}(\\.\\d{3})+,\\d+') OR regexp_matches(d, '${GROUPS('\\.')}') AND regexp_matches(d, '\\..*\\.')`, 'dot_thousands'),
      count(`regexp_full_match(d, '\\d{1,3},\\d{3}')`, 'comma_unclear'),
      count(`regexp_full_match(d, '\\d{1,3}\\.\\d{3}')`, 'dot_unclear'),
      `any_value(v) FILTER (WHERE regexp_full_match(d, '\\d{1,3},\\d{3}')) AS sample`,
      count(`cur <> ''`, 'with_currency'),
      count(`d <> ''`, 'numbers'),
      `list_sort(list(DISTINCT upper(cur)) FILTER (WHERE cur <> ''))::VARCHAR AS currencies`,
    ].join(', ')} FROM (SELECT v, ${digitsOf('v')} AS d, regexp_extract(v, ${re(`(?i)(${CURRENCY})`)}, 1) AS cur FROM (SELECT ${x} AS v FROM ${from}) WHERE v IS NOT NULL)`
  );
}

export function mapSql(x: string, map: Record<string, string>): string {
  const pairs = Object.entries(map);
  return pairs.length ? `CASE ${x} ${pairs.map(([from, to]) => `WHEN ${quoteText(from)} THEN ${quoteText(to)}`).join(' ')} ELSE ${x} END` : x;
}

/** The new value of a step's column, from its present one. */
export function stepSql(step: Step, x: string, kind: Kind): string {
  switch (step.kind) {
    case 'trim': return trimSql(x, kind !== 'text');
    case 'blank': return blankSql(x, sureBlanks(kind));
    case 'blank-maybe': return blankSql(x, maybeBlanks(kind));
    case 'date': return dateSql(x, step.dates!);
    case 'number': return numberSql(x, step.numbers!);
    case 'spelling':
    case 'country':
    case 'typo': return mapSql(x, step.map!);
    default: return x;
  }
}

/** In a column of dates, amounts or addresses, a word such as "none" can't be a real answer, so all of them go. */
export const sureBlanks = (kind: Kind) =>
  kind === 'date' || kind === 'money' || kind === 'number' || kind === 'phone' || kind === 'email' ? [...BLANK_SURE, ...BLANK_MAYBE] : BLANK_SURE;

/** Words that may be a real answer: "none" for medical aid, and NA, which is also Namibia's code. */
export const maybeBlanks = (kind: Kind) => (sureBlanks(kind) !== BLANK_SURE ? [] : kind === 'country' ? BLANK_MAYBE.filter((v) => v !== 'na') : BLANK_MAYBE);

const TOTAL = '(grand |sub ?-?|overall )?(totals?|sum|soma|summe|gesamt)( :| \\(.*\\)|:)?';

/** Rows a row step removes, as a condition on the text table. */
export function rowCondition(step: Step, width: number): string {
  if (step.kind === 'header') {
    const same = step.names!.map((n, j) => `lower(trim(coalesce(c${j}, ''))) = ${quoteText(n.trim().toLowerCase())}`);
    return `(${same.join(' AND ')})`;
  }
  const cols = Array.from({ length: width }, (_, j) => `c${j}`);
  // "Total" in one of the first two columns, and nothing but numbers and gaps elsewhere.
  const says = (c: string) => `coalesce(length(${c}) < 40 AND regexp_matches(${c}, '(?i)total|sum|soma|gesamt'), false) AND regexp_full_match(lower(trim(coalesce(${c}, ''))), ${re(TOTAL)})`;
  const quiet = cols.map((c) => `(${c} IS NULL OR trim(${c}) = '' OR ${says(c)} OR regexp_matches(trim(${c}), ${re(`(?i)${NUMBER_RE}`)}))`);
  return `((${cols.slice(0, 2).map((c) => `(${says(c)})`).join(' OR ')}) AND ${quiet.join(' AND ')}${width > 2 ? ` AND (${cols.map((c) => `(${c} IS NULL OR trim(${c}) = '')::INTEGER`).join(' + ')}) >= 1` : ''})`;
}

/** A query for the table with every switched-on step before `until` applied (all of them by default). */
export function pipelineSql(raw: string, steps: Step[], kinds: Kind[], until?: StepKind): string {
  const width = kinds.length;
  const stop = until ? ORDER.indexOf(until) : ORDER.length;
  let sql = `SELECT * FROM ${raw}`;
  for (const stage of ORDER.slice(0, stop)) {
    const active = steps.filter((s) => s.on && s.kind === stage);
    if (!active.length) continue;
    if (stage === 'header' || stage === 'total') sql = `SELECT * FROM (${sql}) WHERE NOT ${rowCondition(active[0]!, width)}`;
    else if (stage === 'duplicates') sql = `SELECT * FROM (${sql}) QUALIFY row_number() OVER (PARTITION BY ${kinds.map((_, j) => `c${j}`).join(', ')} ORDER BY r) = 1`;
    else sql = `SELECT * REPLACE (${active.map((s) => `${stepSql(s, `c${s.column}`, kinds[s.column!]!)} AS c${s.column}`).join(', ')}) FROM (${sql})`;
  }
  return sql;
}

// ── Spellings ────────────────────────────────────────────────────────────────

/** The same word written differently: case, accents aside, and spaces, dashes or underscores between words. */
export const spellingKey = (v: string) =>
  v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/([a-z\d])[\s_-]+(?=[a-z\d])/g, '$1 ').replace(/(?<=[a-z\d])\.$/, '').trim();

/** One letter added, dropped, changed or swapped with its neighbour. */
export function oneSlip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const [ma, mb] = [a.slice(i, a.length - j), b.slice(i, b.length - j)];
  if (/\d/.test(ma + mb)) return false;
  return (ma.length <= 1 && mb.length <= 1) || (ma.length === 2 && mb.length === 2 && ma[0] === mb[1] && ma[1] === mb[0]);
}

export interface Spellings {
  spelling: Record<string, string>;
  country: Record<string, string>;
  typo: Record<string, string>;
}

/** Which spellings of a category become which, from every distinct value and its rows. Most used wins. */
export function spellingMaps(values: { v: string; n: number }[], isCountry: boolean): Spellings {
  const out: Spellings = { spelling: {}, country: {}, typo: {} };
  const groups = new Map<string, { v: string; n: number }[]>();
  for (const x of values) {
    const key = spellingKey(x.v);
    if (key) groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  const heads: { v: string; n: number; key: string }[] = [];
  // Close calls go to the spelling that looks like the rest of the column: PAID among OPEN and DUE, Paid among Open and Due.
  const caseOf = (v: string) => (/^[^\p{Ll}]*\p{Lu}[^\p{Ll}]*$/u.test(v) ? 'upper' : /\p{Lu}/u.test(v) ? 'mixed' : 'lower');
  const cases = { mixed: 0.5, upper: 0, lower: 0 };
  for (const x of values) cases[caseOf(x.v)] += x.n;
  const usual = (Object.keys(cases) as (keyof typeof cases)[]).sort((a, b) => cases[b] - cases[a])[0];
  const weight = (x: { v: string; n: number }) => x.n * (caseOf(x.v) === usual ? 1.5 : caseOf(x.v) === 'lower' ? 0.95 : 1) * (/[._]$|_/.test(x.v) ? 0.9 : 1);
  for (const [key, list] of groups) {
    const best = [...list].sort((a, b) => weight(b) - weight(a) || a.v.localeCompare(b.v))[0]!;
    for (const x of list) if (x.v !== best.v) out.spelling[x.v] = best.v;
    heads.push({ v: best.v, n: list.reduce((s, x) => s + x.n, 0), key });
  }
  if (isCountry) {
    const byCode = new Map<string, typeof heads>();
    for (const h of heads) {
      const code = countryOf(h.v);
      if (code) byCode.set(code, [...(byCode.get(code) ?? []), h]);
    }
    for (const list of byCode.values()) {
      const best = [...list].sort((a, b) => b.n - a.n)[0]!;
      for (const h of list) if (h !== best) out.country[h.v] = best.v;
    }
  }
  const order = [...heads].sort((a, b) => b.n - a.n);
  for (const h of heads) {
    if (h.key.length < 5 || out.country[h.v]) continue;
    if (isCountry && countryOf(h.v)) continue;
    const target = order.find((t) => t.n >= 5 * h.n && t.key.length >= 5 && oneSlip(h.key, t.key));
    if (target) out.typo[h.v] = target.v;
  }
  return out;
}
