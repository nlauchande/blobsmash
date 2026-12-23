// Acceptance tests for change 0014: what files are about, how they join, the joined table and the report.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi, afterEach, beforeEach, describe, expect, it } from 'vitest';

// Starting DuckDB takes a few seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
import { buildJoined, investigateJoins, shortName, startFile } from '../../../src/detective/investigate';
import { reportHtml } from '../../../src/detective/report';
import { aboutFile, aboutJoin } from '../../../src/detective/words';
import { openBench, type Bench } from './node';

let bench: Bench;
beforeEach(async () => {
  bench = await openBench();
});
afterEach(() => bench.close());

const rows = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i + 1)).join('\n');
const customers = (n = 40) => `customer_id,full_name,email\n${rows(n, (i) => `${i},Ana Nkosi,p${i}@x.com`)}\n`;
const orders = (n = 120, of = 40) => `order_id,customer_id,order_date,total\n${rows(n, (i) => `${i},${(i * 7) % of + 1},2025-01-${String((i % 28) + 1).padStart(2, '0')},${i}.50`)}\n`;

describe('subjects', () => {
  it('says what a file is about and why, and says so when it can’t tell', async () => {
    const c = await bench.add('customers.csv', customers());
    expect(c.guess).toMatchObject({ subject: 'customers', sure: true });
    expect(aboutFile(c)).toMatch(/^This looks like customers: the file is called “customers”/);
    // The same table under a meaningless name is still recognised by its columns.
    expect((await bench.add('export_7.csv', orders())).guess.subject).toBe('orders');
    const x = await bench.add('stuff.csv', `a,b\n${rows(30, (i) => `${i * 1.37},${i % 7}`)}\n`);
    expect(x.guess.subject).toBeUndefined();
    expect(aboutFile(x)).toMatch(/can’t tell/);
  });
});

describe('joins', () => {
  it('suggests the key pair with rows matched, orphans and the kind of join', async () => {
    const c = await bench.add('customers.csv', customers(40));
    const o = await bench.add('orders.csv', orders(120, 44));
    const [j, ...rest] = await investigateJoins(bench.sql, [c, o]);
    expect(rest).toEqual([]);
    expect(j).toMatchObject({ a: { file: c.n, column: 0 }, b: { file: o.n, column: 1 }, type: 'one-to-many', bRows: 120 });
    const [truth] = await bench.sql(`SELECT count(*)::BIGINT AS n FROM f${o.n} WHERE c1::INTEGER <= 40`);
    expect(j!.bMatched).toBe(truth!.n);
    const say = aboutJoin(j!, [c, o], shortName);
    expect(say.title).toBe('customers · customer_id  =  orders · customer_id');
    expect(say.facts.join(' ')).toMatch(/point at a customer_id that isn’t in customers, such as/);
  });

  it('does not join two row numbers that both run 1, 2, 3…', async () => {
    const a = await bench.add('employees.csv', `id,name\n${rows(50, (i) => `${i},Bo Zulu`)}\n`);
    const b = await bench.add('survey.csv', `id,score\n${rows(60, (i) => `${i},${i % 5}`)}\n`);
    const c = await bench.add('visits.csv', `visit_id,minutes\n${rows(70, (i) => `${i},${(i * 3) % 50 + 1}`)}\n`);
    expect(await investigateJoins(bench.sql, [a, b, c])).toEqual([]);
  });

  it('goes by the values when the names share nothing', async () => {
    const a = await bench.add('list.csv', `ref,colour\n${rows(40, (i) => `KX-${i * 37 + 1000},red`)}\n`);
    const b = await bench.add('other.csv', `thing,note\n${rows(90, (i) => `kx-${((i % 40) + 1) * 37 + 1000},hello there my friend`)}\n`);
    const [j] = await investigateJoins(bench.sql, [a, b]);
    expect(j).toMatchObject({ type: 'one-to-many', a: { column: 0 }, b: { column: 0 }, bMatched: 90 });
  });

  it('does not join on words that repeat everywhere', async () => {
    const a = await bench.add('people.csv', `person,city\n${rows(40, (i) => `Ana ${'abcdefgh'[i % 8]} ${i},${['Durban', 'Maputo'][i % 2]}`)}\n`);
    const b = await bench.add('shops.csv', `shop_code,city\n${rows(40, (i) => `S${i},${['Durban', 'Maputo'][i % 2]}`)}\n`);
    expect(await investigateJoins(bench.sql, [a, b])).toEqual([]);
  });

  it('flags many-to-many when the shared list isn’t in the folder', async () => {
    const line = (i: number) => `C-${((i % 30) + 1) * 13 + 100}`;
    const a = await bench.add('orders.csv', `order_no,customer_id,total\n${rows(90, (i) => `${i},${line(i)},5.00`)}\n`);
    const b = await bench.add('tickets.csv', `ticket_id,customer_id,priority\n${rows(90, (i) => `${i},${line(i * 2)},High`)}\n`);
    const [j] = await investigateJoins(bench.sql, [a, b]);
    expect(j).toMatchObject({ type: 'many-to-many', strength: 'worth a look' });
    expect(aboutJoin(j!, [a, b], shortName).facts.join(' ')).toMatch(/Many to many/);
  });

  it('builds the joined table from accepted joins only, one row per starting row', async () => {
    const c = await bench.add('customers.csv', customers(40));
    const o = await bench.add('orders.csv', orders(120, 44));
    const joins = await investigateJoins(bench.sql, [c, o]);
    expect(startFile(joins, [c, o])).toBeUndefined();
    joins[0]!.answer = 'yes';
    expect(startFile(joins, [c, o])).toBe(o.n);
    const made = await buildJoined(bench.sql, [c, o], joins, o.n);
    expect(made.rows).toBe(120);
    const out = await bench.sql('SELECT * EXCLUDE (__r) FROM joined ORDER BY __r');
    expect(Object.keys(out[0]!)).toEqual(['order_id', 'customer_id', 'order_date', 'total', 'full_name', 'email']);
    for (const r of out) expect(r.email).toBe(Number(r.customer_id) <= 40 ? `p${r.customer_id}@x.com` : null);
    // Starting from the other side would repeat rows, so the many side is left out and said so.
    const other = await buildJoined(bench.sql, [c, o], joins, c.n);
    expect(other.rows).toBe(40);
    expect(other.steps.find((s) => s.file === o.n)!.skipped).toMatch(/several rows per customer_id/);
  });

  it('writes a report of every step, with file contents kept as text', async () => {
    const f = await bench.add('orders.csv', 'order_id,note\n1,<script>alert(1)</script>\n2, spaced \n3,N/A\n');
    const html = reportHtml({ when: 'today', files: [f], skipped: new Map(), others: [{ path: 'a<b>.pdf', why: 'A PDF.' }], joins: [], short: shortName });
    for (const s of f.steps) expect(html).toContain(s.title);
    expect(html).toContain('a&lt;b&gt;.pdf');
    expect(html).not.toMatch(/<script/);
  });
});

describe('page', () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, '../../..', path), 'utf8');
  it('is built, has the three ways in, and says files are not changed or uploaded', () => {
    const page = read('detective.html');
    expect(read('vite.config.ts')).toMatch(/detective\.html/);
    expect(page).toMatch(/<a class="back" href="\.\/">← All tasks<\/a>/);
    expect(page).toMatch(/id="folder-picker" type="file" webkitdirectory/);
    expect(page).toMatch(/id="file-picker" type="file" multiple/);
    expect(page).toMatch(/nothing is uploaded/);
    expect(page).toMatch(/Your files are never changed/);
    for (const m of page.matchAll(/(?:src|href)="(https?:[^"]+)"/g)) expect(m[1]).toMatch(/^https:\/\/(github\.com|nlauchande\.github\.io|www\.linkedin\.com|x\.com)\//);
  });
});
