// Acceptance tests for change 0014: what columns hold, and cleaning as suggestions that can be undone.
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answer, recount, type FileCase } from '../../../src/detective/investigate';
import { judgeColumn } from '../../../src/detective/kinds';
import { oneSlip, spellingMaps } from '../../../src/detective/clean';
import { openBench, type Bench } from './node';

// Starting DuckDB takes a few seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let bench: Bench;
beforeAll(async () => {
  bench = await openBench();
});
afterAll(() => bench.close());

const column = async (f: FileCase, j: number) => (await bench.sql(`SELECT c${j} AS v FROM f${f.n} ORDER BY r`)).map((r) => r.v);
const step = (f: FileCase, id: string) => f.steps.find((s) => s.id === id);
const one = (name: string, values: string[]) => bench.add('t.csv', `row,${name}\n${values.map((v, i) => `${i + 101},"${v}"`).join('\n')}\n`);

describe('what a column holds', () => {
  const judge = (name: string, values: string[]) => {
    const counts = new Map<string, number>();
    for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    return judgeColumn(name, { rows: values.length, filled: values.filter(Boolean).length, distinct: counts.size, values: [...counts].map(([v, n]) => ({ v, n })) });
  };
  const many = (make: (i: number) => string) => Array.from({ length: 60 }, (_, i) => make(i));

  it('goes by the values even when the name says nothing', () => {
    expect(judge('a', many((i) => `p${i}@x.co.za`))).toMatchObject({ kind: 'email', why: 'every value is an email address' });
    expect(judge('a', many((i) => `2025-01-${10 + (i % 20)}`)).kind).toBe('date');
    expect(judge('a', many((i) => `+27 82 555 ${1000 + i}`)).kind).toBe('phone');
    expect(judge('a', many((i) => `R ${i}.50`)).kind).toBe('money');
    expect(judge('a', many((i) => String(i).padStart(6, '0'))).kind).toBe('id');
    expect(judge('a', many((i) => ['Kenya', 'Zambia', 'Botswana'][i % 3]!)).kind).toBe('country');
    expect(judge('a', many((i) => ['Open', 'Closed'][i % 2]!)).kind).toBe('category');
    expect(judge('a', many((i) => `The parcel number ${i} came late and the box was wet`)).kind).toBe('text');
  });

  it('does not take room or model codes for amounts of rand', () => {
    expect(judge('room', many((i) => `R${100 + i}`)).kind).toBe('id');
    expect(judge('price', many((i) => `R${100 + i}`)).kind).toBe('money');
  });

  it('is not fooled by a name the values contradict', () => {
    expect(judge('email', many((i) => ['Sent', 'Not sent'][i % 2]!)).kind).toBe('category');
    expect(judge('date', many((i) => String(i * 3 + 7))).kind).toBe('number');
    expect(judge('country', many((i) => String(i))).kind).not.toBe('country');
  });
});

describe('cleaning', () => {
  it('trims and empties blank-like values by default, with a reason, a count and examples', async () => {
    const f = await one('city', [' Durban', 'Durban ', 'Durban', 'N/A', '-', 'Maputo\u00a0', 'Maputo', 'Durban']);
    expect(step(f, 'trim-1')).toMatchObject({ on: true, lossy: false, touched: 3 });
    expect(step(f, 'blank-1')).toMatchObject({ on: true, touched: 2 });
    expect(step(f, 'trim-1')!.why).not.toBe('');
    expect(step(f, 'blank-1')!.examples).toContainEqual({ before: 'N/A', after: '(empty)' });
    expect(await column(f, 1)).toEqual(['Durban', 'Durban', 'Durban', null, null, 'Maputo', 'Maputo', 'Durban']);
  });

  it('every step can be switched off, which brings the original cells back', async () => {
    const before = [' Durban', 'durban', 'Durban', 'N/A', 'Maputo', 'Durban'];
    const f = await one('city', before);
    expect(await column(f, 1)).not.toEqual(before);
    for (const s of f.steps) s.on = false;
    await recount(bench.sql, f);
    expect(await column(f, 1)).toEqual(before);
    expect(await bench.sql(`SELECT c1 AS v FROM f${f.n}_raw ORDER BY r`)).toEqual(before.map((v) => ({ v })));
  });

  it('leaves words that could be answers alone unless told otherwise', async () => {
    const f = await one('medical aid', ['None', 'Bonitas', 'None', 'Bonitas', 'n/a', 'Bonitas']);
    expect(step(f, 'blank-maybe-1')).toMatchObject({ on: false, lossy: true, touched: 2 });
    expect(await column(f, 1)).toEqual(['None', 'Bonitas', 'None', 'Bonitas', null, 'Bonitas']);
    const g = await one('country', ['NA', 'ZA', 'NA', 'BW', 'KE', 'ZA']);
    expect(await column(g, 1)).toEqual(['NA', 'ZA', 'NA', 'BW', 'KE', 'ZA']);
  });

  it('writes mixed dates one way when the column shows which number is the day', async () => {
    const f = await one('date', ['2025-01-31', '31/01/2025', '03/04/2025', '5 Feb 2025', 'Feb 6, 2025', '7-Mar-25', '2025/3/8', '31/02/2025', '25/12/2024 14:30']);
    expect(f.questions).toEqual([]);
    expect(await column(f, 1)).toEqual(['2025-01-31', '2025-01-31', '2025-04-03', '2025-02-05', '2025-02-06', '2025-03-07', '2025-03-08', '31/02/2025', '2024-12-25 14:30']);
    const us = await one('date', ['2025-01-31', '01/31/2025', '03/04/2025']);
    expect(await column(us, 1)).toEqual(['2025-01-31', '2025-01-31', '2025-03-04']);
  });

  it('reads times with am and pm', async () => {
    const f = await one('when', ['1/31/2025 3:45 PM', '2/28/2025 12:00:00 AM', '2025-03-01 09:05', '3/4/2025 12:10 a.m.']);
    expect(await column(f, 1)).toEqual(['2025-01-31 15:45', '2025-02-28', '2025-03-01 09:05', '2025-03-04 00:10']);
  });

  it('asks about a day and month it can’t tell apart, and leaves those cells alone until answered', async () => {
    const f = await one('date', ['2025-01-31', '03/04/2025', '05/06/2025', '07/07/2025', '2025-02-01']);
    expect(f.questions).toHaveLength(1);
    expect(f.questions[0]!.text).toMatch(/day or the month/);
    expect(await column(f, 1)).toEqual(['2025-01-31', '03/04/2025', '05/06/2025', '2025-07-07', '2025-02-01']);
    answer(f, f.questions[0]!.id, 'day');
    await recount(bench.sql, f);
    expect(await column(f, 1)).toEqual(['2025-01-31', '2025-04-03', '2025-06-05', '2025-07-07', '2025-02-01']);
    answer(f, f.questions[0]!.id, 'month');
    await recount(bench.sql, f);
    expect((await column(f, 1))[1]).toBe('2025-03-04');
  });

  it('asks when a column mixes day-first and month-first dates', async () => {
    const f = await one('date', ['31/01/2025', '01/31/2025', '03/04/2025', '2025-02-01']);
    expect(f.questions).toHaveLength(1);
    expect(await column(f, 1)).toEqual(['2025-01-31', '2025-01-31', '03/04/2025', '2025-02-01']);
  });

  it('turns written numbers into plain ones, reading commas and dots by the column', async () => {
    const f = await one('amount', ['R 1 234,50', '12,50', '1.234', '-3,00', '(4,25)', '7', '1.234.567,89']);
    expect(await column(f, 1)).toEqual(['1234.50', '12.50', '1234', '-3.00', '-4.25', '7', '1234567.89']);
    const us = await one('amount', ['$1,234.50', '$1,234', '99.5', '€'.replace('€', '$') + '5.00']);
    expect(await column(us, 1)).toEqual(['1234.50', '1234', '99.5', '5.00']);
  });

  it('asks about a comma it can’t place, and never strips two currencies by default', async () => {
    const f = await one('amount', ['1,234', '99', '5', '12']);
    expect(f.questions).toHaveLength(1);
    expect((await column(f, 1))[0]).toBe('1,234');
    const two = await one('amount', ['$5.00', '€6.00', '$7.00']);
    expect(step(two, 'number-1')).toMatchObject({ on: false, lossy: true });
    expect(await column(two, 1)).toEqual(['$5.00', '€6.00', '$7.00']);
  });

  it('merges spellings by default but only offers to fix slips', async () => {
    const f = await one('status', [...Array(10).fill('Shipped'), 'shipped', 'SHIPPED', 'Shiped', ...Array(6).fill('Off-peak'), 'off peak']);
    expect(step(f, 'spelling-1')).toMatchObject({ on: true, touched: 3 });
    expect(step(f, 'typo-1')).toMatchObject({ on: false, lossy: true, touched: 1 });
    expect(new Set(await column(f, 1))).toEqual(new Set(['Shipped', 'Shiped', 'Off-peak']));
  });

  it('never merges things that only look alike', () => {
    expect(oneSlip('grade 8', 'grade 9')).toBe(false);
    expect(oneSlip('shipped', 'shiped')).toBe(true);
    expect(oneSlip('shipped', 'shpiped')).toBe(true);
    const maps = spellingMaps([{ v: 'Zambia', n: 90 }, { v: 'Gambia', n: 2 }, { v: 'Niger', n: 1 }, { v: 'Nigeria', n: 50 }], true);
    expect(maps).toEqual({ spelling: {}, country: {}, typo: {} });
  });

  it('only suggests removing repeated rows and totals; repeated headers go', async () => {
    const f = await bench.add('sales.csv', 'item,qty,price\nLamp,1,5.00\nDesk,2,6.00\nDesk,2,6.00\nitem,qty,price\nLamp,3,7.00\nTotal,,24.00\n');
    expect(step(f, 'header')).toMatchObject({ on: true, touched: 1 });
    expect(step(f, 'total')).toMatchObject({ on: false, touched: 1, lossy: true });
    expect(step(f, 'duplicates')).toMatchObject({ on: false, touched: 1, lossy: true });
    expect(f.rowsNow).toBe(5);
    for (const s of f.steps) s.on = true;
    await recount(bench.sql, f);
    expect(await column(f, 0)).toEqual(['Lamp', 'Desk', 'Lamp']);
  });
});
