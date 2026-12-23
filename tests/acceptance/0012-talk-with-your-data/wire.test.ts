// Acceptance tests for change 0012: what the model is told, what it may write back, and what happens to a bad reply. Rows 4 to 8 of spec.md.
import { describe, expect, it, vi } from 'vitest';
import { interpret } from '../../../src/ask/interpret';
import { fitWords, linkValues } from '../../../src/ask/link';
import { findMentions } from '../../../src/ask/mentions';
import { buildGrammar, buildMessages, readPlan, unused, type AskColumn } from '../../../src/ask/wire';

const TODAY = '2026-05-14';
const columns: AskColumn[] = [
  { name: 'order "id"', type: 'VARCHAR', family: 'text', unique: true },
  { name: 'city', type: 'VARCHAR', family: 'text' },
  { name: 'status', type: 'VARCHAR', family: 'text' },
  { name: 'amount', type: 'DOUBLE', family: 'number' },
  { name: 'day', type: 'DATE', family: 'date' },
];
const data: Record<string, string[]> = { 'order "id"': ['A1', 'A2'], city: ['Lisbon', 'Porto', 'São Paulo'], status: ['Paid', 'Cancelled'] };
const valuesOf = async (column: string) => ({ values: data[column] ?? [], all: true });
const offer = async (q: string) => {
  const m = findMentions(q, TODAY);
  return { ...m, fits: await fitWords(m.spans, columns, valuesOf, [...m.dates, ...m.numbers].map((x) => x.text), m.named) };
};
const line = (x: object) => JSON.stringify({ show: 'rows', where: [], sort: null, limit: null, ...x });

describe('what the model sees', () => {
  it('the question and the column names, never a value from the file unless allowed', () => {
    const text = JSON.stringify(buildMessages('orders in lisbon', columns));
    expect(text).toContain('- city (text)');
    for (const value of Object.values(data).flat()) expect(text).not.toContain(value);
    const allowed = JSON.stringify(buildMessages('q', columns.map((c) => (c.name === 'city' ? { ...c, samples: ['Lisbon'] } : c))));
    expect(allowed).toContain('Lisbon');
    expect(allowed).not.toContain('Cancelled');
  });
});

describe('what the model may write', () => {
  it('only this file’s columns and the question’s own dates, numbers and words', async () => {
    const grammar = buildGrammar(columns, await offer('total over 10k in Lisbon last quarter by status'));
    expect(grammar).toMatch(/nval ::= \("10000"\)/);
    expect(grammar).toMatch(/dval ::= .*last quarter/);
    // "over" is only ever ">", and nothing here says "not".
    expect(grammar).toContain('ncmp ::= ("\\">\\"") "," "10000"');
    expect(grammar).not.toContain('!=');
    expect(grammar).toContain('sum(amount)');
    expect(grammar).not.toContain('sum(city)');
    // Lisbon is offered for city, and not as a whole value of status.
    const rule = grammar.split('\n').find((l) => l.startsWith('cond ::='))!;
    expect(rule.slice(rule.indexOf('status'), rule.indexOf('amount'))).not.toContain('Lisbon');
    // Grouping by a column where every row differs says nothing.
    expect(grammar.split('\n').find((l) => l.startsWith('group ::='))).not.toContain('id');
    // No groups and no sums unless the question asks for them.
    const plain = buildGrammar(columns, await offer('orders in Lisbon'));
    expect(plain).not.toMatch(/group|calc/);
  });

  it('nothing at all for conditions when the question gives nothing to compare with', async () => {
    const only: AskColumn[] = [{ name: 'amount', type: 'DOUBLE', family: 'number' }];
    const m = findMentions('total amount', TODAY);
    expect(buildGrammar(only, { ...m, fits: new Map() })).toContain('where ::= ",\\"where\\":[]"');
  });
});

describe('reading the reply', () => {
  it('turns a good reply into a plan, with dates worked out by code', async () => {
    const m = await offer('orders over 10k in Lisbon last quarter');
    const got = readPlan(line({ where: [['amount', '>', 10000], ['city', '=', 'Lisbon'], ['day', 'in', 'last quarter']], match: 'all' }), columns, m);
    expect(got).toMatchObject({
      kind: 'plan',
      plan: {
        where: [
          { column: 'amount', op: 'gt', value: '10000' },
          { column: 'city', op: 'eq', value: 'Lisbon' },
          { column: 'day', op: 'between', value: '2026-01-01', value2: '2026-03-31' },
        ],
      },
    });
  });

  it.each([
    ['not JSON', 'Sure! There are 12 orders.'],
    ['an answer instead of a plan', '{"answer":12}'],
    ['an unknown column', line({ where: [['country', '=', 'Lisbon']] })],
    ['an operation the column can’t do', line({ where: [['city', '>', 10000]] })],
    ['a number nobody typed', line({ where: [['amount', '>', 99]] })],
    ['a value nobody typed', line({ where: [['city', '=', 'Porto']] })],
    ['SQL', line({ show: 'rows; DROP TABLE data' })],
    ['a calculation on text', '{"show":"sum(city)","by":[],"where":[],"sort":null,"limit":null}'],
    ['a sort on nothing', line({ sort: 'price desc' })],
    ['a limit nobody typed', line({ limit: 7 })],
  ])('rejects %s', async (_, reply) => {
    expect(readPlan(reply, columns, await offer('orders over 10k in Lisbon'))).toMatchObject({ kind: 'unreadable' });
  });

  it('notices a value of this file the plan leaves out', async () => {
    const m = await offer('cancelled orders in Porto');
    const got = readPlan(line({ where: [['city', '=', 'Porto']] }), columns, m);
    if (got.kind !== 'plan') throw new Error('unreadable');
    expect(unused(got.plan, got.dates, m)).toEqual(['cancelled']);
  });

  it('notices a date or number the plan leaves out', async () => {
    const m = await offer('orders over 10k last quarter');
    const got = readPlan(line({ where: [['amount', '>', 10000]] }), columns, m);
    if (got.kind !== 'plan') throw new Error('unreadable');
    expect(unused(got.plan, got.dates, m)).toEqual(['last quarter']);
  });
});

describe('from question to plan', () => {
  it('asks again once after a bad reply, then gives up plainly', async () => {
    const complete = vi.fn(async () => 'no idea');
    expect(await interpret('orders in Lisbon', columns, TODAY, { complete, valuesOf })).toMatchObject({ kind: 'unreadable' });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('uses the second reply when it is better, and passes on "cannot"', async () => {
    const replies = [line({}), line({ where: [['amount', '>', 500]] })];
    expect(await interpret('orders above 500', columns, TODAY, { complete: async () => replies.shift()!, valuesOf })).toMatchObject({
      kind: 'plan',
      plan: { where: [{ column: 'amount', op: 'gt', value: '500' }] },
      unused: [],
    });
    expect(await interpret('weather in Lisbon', columns, TODAY, { complete: async () => '{"show":"cannot"}', valuesOf })).toEqual({ kind: 'cannot' });
  });
});

describe('what code settles without the model', () => {
  it('turns down what no plan can do, without asking the model', async () => {
    const complete = vi.fn(async () => line({}));
    for (const q of ['delete all cancelled orders', 'why did sales drop?', 'what percentage were refunded?', 'predict next month']) {
      expect(await interpret(q, columns, TODAY, { complete, valuesOf })).toEqual({ kind: 'cannot', byRule: true });
    }
    expect(complete).not.toHaveBeenCalled();
  });

  it('adds a value or period the model skipped when there is one way to read it, and says so', async () => {
    const got = await interpret('cancelled orders in Porto last week', columns, TODAY, { complete: async () => line({ where: [['city', '=', 'Porto']] }), valuesOf });
    if (got.kind !== 'plan') throw new Error(got.kind);
    expect(got.plan.where).toEqual([
      { column: 'city', op: 'eq', value: 'Porto' },
      { column: 'status', op: 'eq', value: 'Cancelled' },
      { column: 'day', op: 'between', value: '2026-05-04', value2: '2026-05-10' },
    ]);
    expect(got.asRead.where).toHaveLength(1);
    expect(got.notes.filter((n) => n.startsWith('Added'))).toHaveLength(2);
  });

  it('leaves out what is said after "not", and never the other way round', async () => {
    const reply = line({ where: [['city', 'not in', ['Lisbon', 'Porto']]], match: 'any' });
    const got = await interpret('orders not in Lisbon or Porto', columns, TODAY, { complete: async () => reply, valuesOf });
    expect(got).toMatchObject({ kind: 'plan', plan: { match: 'all', where: [{ op: 'neq', value: 'Lisbon' }, { op: 'neq', value: 'Porto' }] } });
    expect(readPlan(line({ where: [['city', '=', 'Porto']] }), columns, await offer('orders not in Porto'))).toMatchObject({ kind: 'unreadable' });
  });

  it('groups by what the question names, and takes "top 5" as how many', async () => {
    const byCity = buildGrammar(columns, await offer('total amount per city'));
    expect(byCity).toContain('group ::= ("\\"city\\"")');
    expect(byCity).not.toContain('| rows');
    expect(buildGrammar(columns, await offer('orders each week'))).toContain('group ::= ("\\"week(day)\\"")');
    const top = buildGrammar(columns, await offer('top 5 city by total amount'));
    expect(top).toContain('group ::= ("\\"city\\"")');
    expect(top).toMatch(/limit ::= .*\("5"\)$/m);
    // It is not also a number to compare with.
    expect(top).not.toContain('ncmp');
    expect(top).not.toContain('()');
  });

  it('adds nothing when the "not" could be about something else', async () => {
    const got = await interpret('Porto orders we did not cancel', columns, TODAY, { complete: async () => line({}), valuesOf });
    expect(got).toMatchObject({ kind: 'plan', plan: { where: [] }, unused: ['Porto'] });
  });

  it('reads the comparison off the words around a number or date', () => {
    const ops = (q: string) => findMentions(q, TODAY).numbers[0]!.ops;
    expect([ops('over $50'), ops('at least 50'), ops('50 or more'), ops('fewer than 50'), ops('up to 50'), ops('50 and under'), ops('bigger than 50')]).toEqual([['>'], ['>='], ['>='], ['<'], ['<='], ['<='], ['>']]);
    const when = (q: string) => [...findMentions(q, TODAY).dateOps.values()][0];
    expect([when('before 2020'), when('since March'), when('after 3 May 2026'), when('until yesterday'), when('last month')]).toEqual([['before'], ['since'], ['after'], ['until'], ['in']]);
  });
});

describe('matching values to the file', () => {
  const where = (column: string, op: 'eq' | 'neq' | 'in', value: string) => ({ where: [{ column, op, value }], match: 'all' as const, by: [] });
  it('fixes slips, accents and form, moves a value to the column that has it, and says so', async () => {
    const link = async (...a: Parameters<typeof where>) => linkValues(where(...a), columns, valuesOf);
    expect((await link('city', 'eq', 'lisbn')).plan.where[0]!.value).toBe('Lisbon');
    expect((await link('city', 'eq', 'sao paulo')).plan.where[0]!.value).toBe('São Paulo');
    expect((await link('status', 'neq', 'canceled')).plan.where[0]!.value).toBe('Cancelled');
    const moved = await link('status', 'eq', 'Porto');
    expect(moved.plan.where[0]).toMatchObject({ column: 'city', value: 'Porto' });
    expect(moved.notes).toHaveLength(1);
  });

  it('keeps a value that isn’t in the file and says it isn’t there', async () => {
    const { plan, notes } = await linkValues(where('city', 'eq', 'Paris'), columns, valuesOf);
    expect(plan.where[0]!.value).toBe('Paris');
    expect(notes[0]).toContain('No row has “Paris” in city');
  });
});
