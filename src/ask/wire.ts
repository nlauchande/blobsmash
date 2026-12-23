/**
 * What goes to the model and what may come back.
 *
 * The model sees column names, their kind and the question, never a row. (Common
 * values too, but only if the person ticks that box.) It answers in one line of
 * JSON, and a grammar built here from the file's own columns and the
 * question's own words leaves it no way to write anything else: no unknown
 * column, no operation that column can't do, no value nobody typed. `readPlan`
 * checks all of it again, so nothing rests on the runtime getting that right.
 * Pure and DOM-free.
 */
import type { Column, Criterion, Op } from '../filter/query';
import type { DatePhrase } from './dates';
import { distance, nameWords, plain, stem, type Fits } from './link';
import { DATE_OPS, type DateOp, type Mentions, type NumberOp } from './mentions';
import { canCalc, GRAINS, type Calc, type Group, type Plan } from './plan';

export interface AskColumn extends Column {
  /** Common values, only when the person allowed it. */
  samples?: string[];
  /** Every row has its own value (an order number), so grouping by it says nothing. */
  unique?: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type Reading =
  | { kind: 'plan'; plan: Plan; dates: DatePhrase[] }
  /** The model says this file can't answer it. */
  | { kind: 'cannot' }
  /** Not something a plan can be made from. */
  | { kind: 'unreadable'; why: string };

export const MAX_CONDITIONS = 6;
const MAX_LIST = 10;

// ── Names the model uses ─────────────────────────────────────────────────────

const quoted = (s: string) => JSON.stringify(s);

/** Every calculation this file allows, by the exact text the model writes. */
function calcs(columns: Column[]): Map<string, Calc> {
  const out = new Map<string, Calc>([['count(*)', { fn: 'count' }]]);
  for (const c of columns) {
    out.set(`count(distinct ${c.name})`, { fn: 'unique', column: c.name });
    for (const fn of ['sum', 'avg', 'min', 'max'] as const) if (canCalc(fn, c)) out.set(`${fn}(${c.name})`, { fn, column: c.name });
  }
  return out;
}

/** Dates are grouped by a period; everything else by its value. */
function groups(columns: AskColumn[]): Map<string, Group> {
  const out = new Map<string, Group>();
  for (const c of columns) {
    // Moments differ on every row, but not their days or months.
    if (c.unique && c.family !== 'date') continue;
    if (c.family === 'date') for (const grain of GRAINS) out.set(`${grain}(${c.name})`, { column: c.name, grain });
    else out.set(c.name, { column: c.name });
  }
  return out;
}

/**
 * The groups this question can mean. When it says "per city" or "by month" and
 * the file has that, it means exactly that, and a plain list won't do.
 */
function groupsFor(columns: AskColumn[], offer: Offer): { groups: Map<string, Group>; asked: boolean } {
  if (!offer.grouped) return { groups: new Map(), asked: false };
  const all = groups(columns);
  const named = new Set<string>();
  for (const words of offer.per) {
    // The first word that names a column decides: "each agent have" is about agents.
    for (const word of words.split(/\s+/).map(stem)) {
      const hits = columns.filter((c) => c.family !== 'number' && nameWords(c.name).some((n) => n === word || (n.length > 4 && distance(n, word, 1) <= 1)));
      if (hits.length === 0) continue;
      for (const c of hits) named.add(c.name);
      break;
    }
  }
  // "by channel and priority": whatever is named beside one that counts.
  const picked = [...all].filter(([, g]) => (g.grain ? (offer.grain ? g.grain === offer.grain : named.has(g.column)) : named.has(g.column)));
  if (picked.length === 0) return { groups: all, asked: false };
  const said = new Set(offer.per.flatMap((w) => w.split(/\s+/)).map(stem));
  const beside = [...all].filter(([, g]) => !g.grain && nameWords(g.column).some((n) => said.has(n)) && columnOf(columns, g.column)?.family !== 'number');
  return { groups: new Map([...picked, ...beside]), asked: true };
}
const columnOf = (columns: AskColumn[], name: string) => columns.find((c) => c.name === name);

const TEXT_OPS: Record<string, Op> = {
  '=': 'eq',
  '!=': 'neq',
  contains: 'contains',
  'not contains': 'not_contains',
  'starts with': 'starts',
  'ends with': 'ends',
};
const NUMBER_OPS: Record<NumberOp, Op> = { '=': 'eq', '!=': 'neq', '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' };

// ── Prompt ───────────────────────────────────────────────────────────────────

const RULES = `You turn a question about a table into one line of JSON. You never answer the question yourself.

"show": "rows" to list rows, or one calculation: count(*), count(distinct x), sum(x), avg(x), min(x), max(x).
"by": groups for "per x", "by x", "each x", "which x has the most". Dates are grouped as year(x), quarter(x), month(x), week(x) or day(x).
"where": conditions [column, operation, value]. Only what the question asks for. Copy values from the question. Dates use "in", "before", "after", "since", "until" or "between". "not in" takes a list.
"match": "any" when conditions are joined by "or", otherwise "all".
"sort": for rows "column desc" or "column asc"; for groups "desc" or "asc"; else null.
"limit": how many rows or groups, else null.

Write {"show":"cannot"} if no column holds what is asked, or if it needs anything else: percentages, forecasts, reasons, advice, comparing two results, changing the file, or general knowledge.`;

const EXAMPLE_TABLE = `Columns:
- employee (text)
- department (text)
- salary (number)
- start_date (date)
- remote (yes/no)`;

/** Worked examples on a table that is in no test, so none of them gives an answer away. */
const EXAMPLES: [string, string][] = [
  ['Legal people earning over 50k', '{"show":"rows","where":[["department","=","Legal"],["salary",">",50000]],"match":"all","sort":null,"limit":null}'],
  ['how many staff per department?', '{"show":"count(*)","by":["department"],"where":[],"sort":null,"limit":null}'],
  ['what is our staff turnover rate?', '{"show":"cannot"}'],
  [
    'top 3 departments by average salary for remote staff',
    '{"show":"avg(salary)","by":["department"],"where":[["remote","=",true]],"sort":"desc","limit":3}',
  ],
  [
    'who started last year in Finance or Sales? newest first',
    '{"show":"rows","where":[["start_date","in","last year"],["department","in",["Finance","Sales"]]],"match":"all","sort":"start_date desc","limit":null}',
  ],
  ['average pay of everyone not in Sales', '{"show":"avg(salary)","by":[],"where":[["department","!=","Sales"]],"sort":null,"limit":null}'],
  ['total pay by month since 2023', '{"show":"sum(salary)","by":["month(start_date)"],"where":[["start_date","since","2023"]],"sort":null,"limit":null}'],
  ['whats the weather in Paris', '{"show":"cannot"}'],
  [
    'which department has the lowest number of people without a start date',
    '{"show":"count(*)","by":["department"],"where":[["start_date","empty"]],"sort":"asc","limit":1}',
  ],
];

const KIND: Record<Column['family'], string> = { text: 'text', number: 'number', date: 'date', boolean: 'yes/no' };

export function schemaText(columns: AskColumn[]): string {
  return `Columns:\n${columns
    .map((c) => `- ${c.name} (${KIND[c.family]})${c.samples?.length ? `, such as ${c.samples.map((s) => quoted(s)).join(', ')}` : ''}`)
    .join('\n')}`;
}

export function buildMessages(question: string, columns: AskColumn[]): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'system', content: RULES }];
  EXAMPLES.forEach(([q, a], i) => {
    messages.push({ role: 'user', content: `${i === 0 ? `${EXAMPLE_TABLE}\n\n` : ''}Question: ${q}` }, { role: 'assistant', content: a });
  });
  // The question comes last, so a second question about the same file reuses everything before it.
  messages.push({ role: 'user', content: `New table.\n${schemaText(columns)}\n\nQuestion: ${question.trim().replace(/\s+/g, ' ')}` });
  return messages;
}

// ── Grammar (GBNF, as llama.cpp reads it) ────────────────────────────────────

const lit = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;
const anyOf = (items: Iterable<string>) => `(${[...new Set(items)].map((i) => lit(i)).join(' | ')})`;
const jsonAnyOf = (items: Iterable<string>) => anyOf([...items].map(quoted));

/** What a question's words allow: see fitWords in link.ts. */
export interface Offer extends Mentions {
  fits: Fits;
}

/** Values a condition on this text column may use: whole ones to be equal to, others to look for inside. */
function textValues(column: AskColumn, offer: Offer): { whole: string[]; some: string[] } {
  const { exact = [], part = [], free = [] } = offer.fits.get(column.name) ?? {};
  const whole = [...new Set([...exact, ...(column.samples ?? [])])];
  return { whole, some: [...new Set([...part, ...free])] };
}

/** The text comparisons this question can mean. "Not" is only on offer if the question leaves something out. */
function textOps(offer: Offer): { whole: string[]; some: string[] } {
  return {
    whole: ['=', ...(offer.negated ? ['!='] : [])],
    some: ['contains', ...(offer.negated ? ['not contains'] : []), ...(offer.edges ? ['starts with', 'ends with'] : [])],
  };
}

/** A value said right after "not" is only ever left out. */
const allows = (offer: Offer, op: string, value: string) => op === '!=' || op === 'not contains' || op === 'not in' || !offer.without.has(value);

/** Limits: small whole numbers from the question, and 1 for "which … most". */
const limits = (offer: Offer) => offer.cut !== undefined ? [offer.cut] : [
  ...new Set([...(offer.single ? [1] : []), ...offer.numbers.filter((n) => n.ops.length !== 1 && Number.isInteger(n.value) && n.value > 0 && n.value <= 1000).map((n) => n.value)]),
];

export function buildGrammar(columns: AskColumn[], offer: Offer): string {
  const rules: string[] = [];
  const conditions: string[] = [];
  /** The values themselves, and each with the comparisons it can have. */
  const shared = (name: string, values: { text: string; ops: readonly string[] }[]) => {
    if (values.length === 0) return 0;
    rules.push(`${name}val ::= ${anyOf(values.map((v) => v.text))}`);
    rules.push(`${name}cmp ::= ${values.map((v) => `${jsonAnyOf(v.ops)} "," ${lit(v.text)}`).join(' | ')}`);
    return values.length;
  };
  const numbers = shared('n', offer.numbers.filter((n) => n.ops.length > 0).map((n) => ({ text: String(n.value), ops: n.ops })));
  const dates = shared('d', offer.dates.map((d) => ({ text: quoted(d.text), ops: offer.dateOps.get(d) ?? DATE_OPS })));
  const ops = textOps(offer);
  const orNone = (options: string[], none: string[]) => [...options, ...(offer.blanks ? none.map((n) => lit(quoted(n))) : [])];

  columns.forEach((c, i) => {
    let options: string[] = [];
    switch (c.family) {
      case 'text': {
        const { whole, some } = textValues(c, offer);
        // Each value with the comparisons it can have: "not in Porto" is never "=".
        for (const op of ops.whole) {
          const fit = whole.filter((v) => allows(offer, op, v));
          if (fit.length > 0) options.push(`${lit(`${quoted(op)},`)} ${jsonAnyOf(fit)}`);
          if (fit.length < 2) continue;
          const w = `w${i}${op === '=' ? 'in' : 'out'}`;
          rules.push(`${w} ::= ${jsonAnyOf(fit)}`);
          options.push(`${lit(`${quoted(op === '=' ? 'in' : 'not in')},[`)} ${w} ("," ${w}){1,${MAX_LIST - 1}} "]"`);
        }
        for (const op of ops.some) {
          const fit = some.filter((v) => allows(offer, op, v));
          if (fit.length > 0) options.push(`${lit(`${quoted(op)},`)} ${jsonAnyOf(fit)}`);
        }
        options = orNone(options, ['empty', 'not empty']);
        break;
      }
      case 'number':
        if (numbers > 0) options.push('ncmp');
        if (numbers > 1) options.push('"\\"between\\",[" nval "," nval "]"');
        options = orNone(options, ['empty', 'not empty']);
        break;
      case 'date':
        if (dates > 0) options.push('dcmp');
        if (dates > 1) options.push('"\\"between\\",[" dval "," dval "]"');
        options = orNone(options, ['empty', 'not empty']);
        break;
      case 'boolean':
        options = orNone(['"\\"=\\"," ("true" | "false")'], ['empty']);
    }
    if (options.length > 0) conditions.push(`${lit(`[${quoted(c.name)},`)} (${options.join(' | ')}) "]"`);
  });
  if (conditions.length > 0) rules.push(`cond ::= ${conditions.join(' | ')}`);

  const orders = columns.flatMap((c) => [`${c.name} desc`, `${c.name} asc`]);
  const cuts = limits(offer).map(String);
  const { groups: can, asked } = groupsFor(columns, offer);
  const by = [...can.keys()];
  return [
    `root ::= "{\\"show\\":" (cannot${asked ? '' : ' | rows'}${offer.calculated ? ' | calc' : ''})`,
    'cannot ::= "\\"cannot\\"}"',
    `rows ::= "\\"rows\\"" where ",\\"sort\\":" ("null" | ${jsonAnyOf(orders)}) limit "}"`,
    ...(offer.calculated ? [`calc ::= ${jsonAnyOf(calcs(columns).keys())} ",\\"by\\":[" ${by.length > 0 ? asked ? 'group ("," group)? ' : '(group ("," group)?)? ' : ''}"]" where ",\\"sort\\":" ("null" | "\\"desc\\"" | "\\"asc\\"") limit "}"`] : []),
    ...(by.length > 0 ? [`group ::= ${jsonAnyOf(by)}`] : []),
    conditions.length > 0
      ? `where ::= ",\\"where\\":[" ("]" | cond "]" | cond ("," cond){1,${MAX_CONDITIONS - 1}} "],\\"match\\":" ("\\"all\\"" | "\\"any\\""))`
      : 'where ::= ",\\"where\\":[]"',
    `limit ::= ",\\"limit\\":" ${offer.cut !== undefined ? anyOf(cuts) : `("null"${cuts.length > 0 ? ` | ${anyOf(cuts)}` : ''})`}`,
    ...rules,
  ].join('\n');
}

// ── Reading the reply ────────────────────────────────────────────────────────

class Unreadable extends Error {}

const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const previousDay = (day: string) => shift(day, -1);
const nextDay = (day: string) => shift(day, 1);
const LAST_MOMENT = ' 23:59:59.999999';

/** A date phrase as a filter, by what the column holds: whole days, or moments. */
export function dateCriterion(column: Column, op: DateOp | 'between', from: string, to: string): Criterion {
  const wholeDays = column.type.toUpperCase() === 'DATE';
  const endOf = (day: string) => (wholeDays ? day : day + LAST_MOMENT);
  const base = { column: column.name };
  switch (op) {
    case 'before':
      return { ...base, op: 'before', value: from };
    case 'after':
      return { ...base, op: 'after', value: endOf(to) };
    case 'since':
      return { ...base, op: 'after', value: endOf(previousDay(from)) };
    case 'until':
      return { ...base, op: 'before', value: nextDay(to) };
    case 'in':
    case 'between':
      return wholeDays && from === to ? { ...base, op: 'eq', value: from } : { ...base, op: 'between', value: from, value2: endOf(to) };
  }
}

function readCondition(raw: unknown, columns: AskColumn[], mentions: Offer, used: Set<DatePhrase>): Criterion | Criterion[] {
  if (!Array.isArray(raw)) throw new Unreadable('A condition is not a list.');
  const [name, op, value] = raw as [unknown, unknown, unknown];
  const column = columns.find((c) => c.name === name);
  if (!column) throw new Unreadable(`There is no column “${String(name)}”.`);
  const bad = () => new Unreadable(`“${String(op)}” with ${JSON.stringify(value)} doesn’t work on ${column.name}.`);
  if (op === 'empty') return { column: column.name, op: 'empty', value: '' };
  if (op === 'not empty' && column.family !== 'boolean') return { column: column.name, op: 'not_empty', value: '' };

  switch (column.family) {
    case 'boolean':
      if (op !== '=' || typeof value !== 'boolean') throw bad();
      return { column: column.name, op: value ? 'is_true' : 'is_false', value: '' };
    case 'number': {
      const typed = (v: unknown, how?: NumberOp) => {
        if (!mentions.numbers.some((n) => n.value === v && (how === undefined || n.ops.includes(how)))) throw bad();
        return String(v);
      };
      if (op === 'between' && Array.isArray(value) && value.length === 2) {
        const [a, b] = [...value].sort((x, y) => Number(x) - Number(y));
        return { column: column.name, op: 'between', value: typed(a), value2: typed(b) };
      }
      const known = NUMBER_OPS[op as NumberOp];
      if (!known) throw bad();
      return { column: column.name, op: known, value: typed(value, op as NumberOp) };
    }
    case 'date': {
      const phrase = (v: unknown) => {
        const found = mentions.dates.find((d) => d.text === v);
        if (!found) throw bad();
        used.add(found);
        return found;
      };
      if (op === 'between' && Array.isArray(value) && value.length === 2) {
        const [a, b] = [phrase(value[0]), phrase(value[1])];
        return dateCriterion(column, 'between', a.from < b.from ? a.from : b.from, a.to > b.to ? a.to : b.to);
      }
      const known = DATE_OPS.find((o) => o === op);
      if (!known) throw bad();
      const said = phrase(value);
      if (!mentions.dateOps.get(said)?.includes(known)) throw bad();
      const { from, to } = said;
      return dateCriterion(column, known, from, to);
    }
    case 'text': {
      const { whole, some } = textValues(column, mentions);
      const ops = textOps(mentions);
      const list = op === 'in' || (op === 'not in' && mentions.negated);
      if (!list && ![...ops.whole, ...ops.some].includes(String(op))) throw bad();
      const typed = (v: unknown) => {
        if (typeof v !== 'string' || !(list || ops.whole.includes(String(op)) ? whole : some).includes(v) || !allows(mentions, String(op), v)) throw bad();
        return v;
      };
      if (list && Array.isArray(value) && value.length > 0) {
        const values = [...new Set(value.map(typed))];
        if (op === 'not in') return values.map((v) => ({ column: column.name, op: 'neq', value: v }));
        return { column: column.name, op: values.length === 1 ? 'eq' : 'in', value: values.join(', ') };
      }
      const known = TEXT_OPS[String(op)];
      if (!known) throw bad();
      return { column: column.name, op: known, value: typed(value) };
    }
  }
}

/** Turns the model's line into a plan, or says why it can't be one. Trusts nothing. */
export function readPlan(reply: string, columns: AskColumn[], mentions: Offer): Reading {
  try {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(reply) as Record<string, unknown>;
    } catch {
      throw new Unreadable('The reply is not JSON.');
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Unreadable('The reply is not an object.');
    if (raw.show === 'cannot') return { kind: 'cannot' };

    const calc = raw.show === 'rows' ? undefined : calcs(columns).get(String(raw.show));
    if (!calc && raw.show !== 'rows') throw new Unreadable(`“${String(raw.show)}” is not something this file can show.`);

    const by: Group[] = [];
    if (calc) {
      const known = groupsFor(columns, mentions).groups;
      for (const g of Array.isArray(raw.by) ? raw.by : []) {
        const group = known.get(String(g));
        if (!group) throw new Unreadable(`Can’t group by “${String(g)}”.`);
        if (!by.some((x) => x.column === group.column && x.grain === group.grain)) by.push(group);
      }
    }
    if (by.length > 2) throw new Unreadable('Too many groups.');

    if (!Array.isArray(raw.where) || raw.where.length > MAX_CONDITIONS) throw new Unreadable('The conditions are not a short list.');
    const used = new Set<DatePhrase>();
    const where: Criterion[] = [];
    for (const c of raw.where) {
      for (const criterion of [readCondition(c, columns, mentions, used)].flat()) {
        if (!where.some((w) => JSON.stringify(w) === JSON.stringify(criterion))) where.push(criterion);
      }
    }

    let sort: Plan['sort'];
    if (raw.sort !== null && raw.sort !== undefined) {
      const m = /^(?:([\s\S]+) )?(asc|desc)$/.exec(String(raw.sort));
      const dir = m?.[2] as 'asc' | 'desc' | undefined;
      if (!dir) throw new Unreadable('The sort order is unclear.');
      if (calc) sort = { dir };
      else if (columns.some((c) => c.name === m![1])) sort = { column: m![1], dir };
      else throw new Unreadable(`Can’t sort by “${String(m![1])}”.`);
    }

    let limit: number | undefined;
    if (raw.limit !== null && raw.limit !== undefined) {
      if (!limits(mentions).includes(raw.limit as number)) throw new Unreadable('The limit is not a number from the question.');
      limit = raw.limit as number;
    }

    // "not in Porto or Faro" leaves out both, whatever joins them.
    const onlyOut = where.length > 0 && where.every((c) => c.op === 'neq' || c.op === 'not_contains');
    const plan: Plan = { where, match: raw.match === 'any' && !onlyOut ? 'any' : 'all', by, ...(calc ? { calc } : {}) };
    // One number has nothing to sort or cut short.
    if (sort && (!calc || by.length > 0)) plan.sort = sort;
    if (limit !== undefined && (!calc || by.length > 0)) plan.limit = limit;
    return { kind: 'plan', plan, dates: [...used] };
  } catch (error) {
    if (error instanceof Unreadable) return { kind: 'unreadable', why: error.message };
    throw error;
  }
}

/**
 * Dates, numbers and values of this file in the question that the plan makes no use of. Each is
 * worth telling the person about: it is usually a condition the model missed.
 */
export function unused(plan: Plan, usedDates: DatePhrase[], mentions: Offer): string[] {
  const text = plan.where.flatMap((c) => [c.value, c.value2 ?? '']).join(' ');
  const numbers = new Set([...(text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number), ...(plan.limit === undefined ? [] : [plan.limit])]);
  const dates = mentions.dates.filter((d) => !usedDates.includes(d) && !(/^\d{4}$/.test(d.text) && numbers.has(Number(d.text))));
  const years = new Set(mentions.dates.map((d) => d.text));
  const words = ` ${plain(text)} `;
  const names = new Set([...plan.by.map((g) => g.column), plan.calc?.column, plan.sort?.column, ...plan.where.map((c) => c.column)].flatMap((n) => nameWords(n ?? '')));
  const values = [...new Set([...mentions.fits.values()].flatMap((f) => f.sure))].filter((v) => !words.includes(` ${plain(v)} `) && !plain(v).split(' ').every((w) => names.has(stem(w))));
  // "South" says nothing more once "South East" is on the list.
  const longest = values.filter((v) => !values.some((o) => o !== v && ` ${plain(o)} `.includes(` ${plain(v)} `)));
  return [
    ...longest,
    ...dates.map((d) => d.text),
    ...mentions.numbers.filter((n) => n.digits && !years.has(n.text) && !numbers.has(n.value) && !text.includes(n.text)).map((n) => n.text),
  ];
}

/**
 * Conditions the question spells out and the model skipped, when there is only
 * one way to read them: a value found in exactly one column, or a period when
 * the file has exactly one date column. The person is told about each.
 */
export function fillIn(plan: Plan, usedDates: DatePhrase[], columns: AskColumn[], mentions: Offer): { plan: Plan; dates: DatePhrase[]; notes: string[] } {
  if (plan.match === 'any' && plan.where.length > 1) return { plan, dates: usedDates, notes: [] };
  const notes: string[] = [];
  const where = plan.where.map((c) => ({ ...c }));
  const dates = [...usedDates];
  const left = unused(plan, usedDates, mentions);
  for (const text of left) {
    const homes = [...mentions.fits].filter(([, f]) => f.sure.includes(text)).map(([name]) => name);
    if (homes.length !== 1 || text.includes(',')) continue;
    const there = where.filter((c) => c.column === homes[0]);
    if (mentions.without.has(text)) where.push({ column: homes[0]!, op: 'neq', value: text });
    // There is a "not" somewhere, and it could be about this.
    else if (mentions.negated) continue;
    else if (there.length === 0) where.push({ column: homes[0]!, op: 'eq', value: text });
    else if (there.length === 1 && (there[0]!.op === 'eq' || there[0]!.op === 'in') && !there[0]!.value.includes(text)) {
      Object.assign(there[0]!, { op: 'in', value: `${there[0]!.value}, ${text}` });
    } else continue;
    notes.push(`Added “${text}” in ${homes[0]}, because your question says it.`);
  }
  const days = columns.filter((c) => c.family === 'date');
  const missing = mentions.dates.filter((d) => left.includes(d.text));
  const [date] = missing;
  const ops = date && mentions.dateOps.get(date);
  if (date && !mentions.negated && missing.length === 1 && mentions.dates.length === 1 && ops?.length === 1 && days.length === 1 && !where.some((c) => c.column === days[0]!.name)) {
    where.push(dateCriterion(days[0]!, ops[0]!, date.from, date.to));
    dates.push(date);
    notes.push(`Added “${date.text}” in ${days[0]!.name}, because your question says it.`);
  }
  return notes.length === 0 ? { plan, dates: usedDates, notes } : { plan: { ...plan, where, match: 'all' }, dates, notes };
}
