/**
 * Three small public folders, not made by me: dbt's Jaffle Shop, nycflights13's lookup files, and
 * Northwind. The answers below were typed in from the files' first lines before any rule was run
 * on them. Jaffle Shop and nycflights13 could be looked at while fixing rules; Northwind only once,
 * at the end. The files are not committed; see SOURCES. There is no known-clean copy, so
 * cleaning is listed for reading, not scored.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { investigateJoins } from '../../../src/detective/investigate';
import { toText } from '../../../src/detective/read';
import { openBench } from '../../../tests/acceptance/0014-detective/node';

export const SOURCES = {
  jaffle: 'https://raw.githubusercontent.com/dbt-labs/jaffle-shop-classic/main/seeds/',
  flights: 'https://raw.githubusercontent.com/tidyverse/nycflights13/main/data-raw/',
  northwind: 'https://raw.githubusercontent.com/neo4j-contrib/northwind-neo4j/master/data/',
};

interface Answers {
  /** Subject (null: not one of the detective's subjects), then each column's kind; "a|b" when either is fair. */
  files: Record<string, { subject: string | null; kinds: string }>;
  joins: [string, string][];
}

export const REAL: Record<keyof typeof SOURCES, Answers> = {
  jaffle: {
    files: {
      'raw_customers.csv': { subject: 'customers', kinds: 'id name name|text|category' },
      'raw_orders.csv': { subject: 'orders', kinds: 'id id date category' },
      'raw_payments.csv': { subject: 'payments', kinds: 'id id category money' },
    },
    joins: [['raw_customers.csv:id', 'raw_orders.csv:user_id'], ['raw_orders.csv:id', 'raw_payments.csv:order_id']],
  },
  flights: {
    files: {
      'airlines.csv': { subject: null, kinds: 'id name' },
      'airports.csv': { subject: null, kinds: 'id name|text number number number number category category' },
      'planes.csv': { subject: null, kinds: 'id number|date category name|category category|id|text number number number category' },
    },
    joins: [],
  },
  northwind: {
    files: {
      'categories.csv': { subject: null, kinds: 'id category|name|text text text' },
      'customers.csv': { subject: 'customers', kinds: 'id name name category|text text category|text category|text id country phone phone' },
      'employee-territories.csv': { subject: null, kinds: 'id id' },
      'employees.csv': { subject: 'employees', kinds: 'id name name category|text category date date text category|text category id country phone id|number text text id text' },
      'order-details.csv': { subject: 'order lines', kinds: 'id id money number number|money' },
      'orders.csv': { subject: 'orders', kinds: 'id id id date date date id money name|text text category|text category|text id country' },
      'products.csv': { subject: 'products', kinds: 'id name|text id id text money number number number yes/no' },
      'regions.csv': { subject: null, kinds: 'id category|text' },
      'shippers.csv': { subject: null, kinds: 'id name phone' },
      'suppliers.csv': { subject: 'suppliers', kinds: 'id name name category|text text category|text category|text id country phone phone text' },
      'territories.csv': { subject: null, kinds: 'id category|text id' },
    },
    joins: [
      ['categories.csv:categoryID', 'products.csv:categoryID'],
      ['suppliers.csv:supplierID', 'products.csv:supplierID'],
      ['products.csv:productID', 'order-details.csv:productID'],
      ['orders.csv:orderID', 'order-details.csv:orderID'],
      ['customers.csv:customerID', 'orders.csv:customerID'],
      ['employees.csv:employeeID', 'orders.csv:employeeID'],
      ['shippers.csv:shipperID', 'orders.csv:shipVia'],
      ['employees.csv:employeeID', 'employee-territories.csv:employeeID'],
      ['territories.csv:territoryID', 'employee-territories.csv:territoryID'],
      ['regions.csv:regionID', 'territories.csv:regionID'],
    ],
  },
};

export async function scoreReal(dir: string, name: keyof typeof SOURCES) {
  const bench = await openBench();
  const { files, joins } = REAL[name];
  const cases = [];
  for (const path of Object.keys(files)) cases.push(await bench.add(path, toText(new Uint8Array(readFileSync(join(dir, name, path))))));
  const subjects = cases.map((c) => ({ file: c.path, truth: files[c.path]!.subject, said: c.guess.subject ?? null }));
  const kinds = cases.flatMap((c) => {
    const truth = files[c.path]!.kinds.split(' ');
    // A row with too many cells adds a column with no name in the file; that counts as a mistake.
    if (truth.length > c.columns.length) throw new Error(`${c.path}: ${truth.length} answers for ${c.columns.length} columns`);
    return c.columns.map((x, j) => ({ file: c.path, column: x.name, truth: truth[j] ?? 'no such column', said: x.kind, right: (truth[j] ?? '').split('|').includes(x.kind) }));
  });
  const found = (await investigateJoins(bench.sql, cases)).map((j) => {
    const end = (e: { file: number; column: number }) => { const c = cases.find((x) => x.n === e.file)!; return `${c.path}:${c.columns[e.column]!.name}`; };
    return { ends: [end(j.a), end(j.b)] as [string, string], type: j.type, strength: j.strength };
  });
  const is = (x: [string, string], y: [string, string]) => [...x].sort().join() === [...y].sort().join();
  const steps = cases.flatMap((c) => c.steps.filter((s) => s.touched).map((s) => ({ file: c.path, step: s.title, on: s.on, touched: s.touched, examples: s.examples.map((e) => ({ before: e.before.slice(0, 80), after: e.after.slice(0, 80) })) })));
  const questions = cases.flatMap((c) => c.questions.map((q) => `${c.path}: ${q.text}`));
  bench.close();
  return {
    folder: name, source: SOURCES[name], files: cases.map((c) => ({ path: c.path, rows: c.rows, columns: c.columns.length })), subjects, kinds, steps, questions,
    joins: { truth: joins, suggested: found, missed: joins.filter((t) => !found.some((f) => is(f.ends, t))), wrong: found.filter((f) => !joins.some((t) => is(f.ends, t))) },
  };
}
