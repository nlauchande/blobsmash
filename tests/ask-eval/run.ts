/**
 * Asks a real model every question in the eval set, in a real browser, through
 * the runtime the page ships (wllama), and scores the answers in DuckDB.
 * See run.mjs for how to start it. Bundled for Node by run.mjs.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { interpret, type Interpreted } from '../../src/ask/interpret';
import type { ChatMessage } from '../../src/ask/wire';
import { DEV } from './dev';
import { TODAY, type Case, type Table } from './dsl';
import { HELD_OUT } from './held-out';
import { canonical, openTable, sameRows, type Bench } from './score';

/** Something that can answer: the page run.mjs opens. */
export interface Model {
  load(): Promise<unknown>;
  complete(messages: ChatMessage[], grammar: string): Promise<{ text: string; timings: Record<string, number> }>;
}

export interface Options {
  model: string;
  split: 'dev' | 'held-out';
  threads: number;
  samples: boolean;
  grammar: boolean;
  out: string;
  /** Stop starting new questions after this long, so the shared machine gets a turn. */
  budgetMs: number;
  only?: string;
  /** "0/2": every second table, starting with the first. */
  shard?: string;
}

export interface Result {
  table: string;
  q: string;
  tags: string[];
  reply: string[];
  outcome: Interpreted['kind'];
  /** Turned down by its own words; the model wasn't asked. */
  byRule?: boolean;
  valid: boolean;
  exact: boolean;
  right: boolean;
  /** The model's own plan is right, before our code filled in or matched anything. */
  rightUnlinked: boolean;
  got?: string;
  notes?: string[];
  unused?: string[];
  promptTokens: number;
  cachedTokens: number;
  promptMs: number;
  outTokens: number;
  outMs: number;
}

function score(c: Case, got: Interpreted, bench: Bench) {
  const refused = got.kind === 'cannot';
  const wanted = c.want.filter((w) => w !== 'cannot');
  const refuse = c.want.includes('cannot');
  if (got.kind !== 'plan') return { valid: refused, exact: refused && refuse, right: refused && refuse, rightUnlinked: refused && refuse };
  return {
    valid: true,
    exact: wanted.some((w) => canonical(w, bench.columns) === canonical(got.plan, bench.columns)),
    right: wanted.some((w) => sameRows(got.plan, w, bench)),
    rightUnlinked: wanted.some((w) => sameRows(got.asRead, w, bench)),
  };
}

/** The most common values, the way the page would offer them. */
function samplesOf(bench: Bench, column: string): string[] | undefined {
  const values = bench.values(column);
  return values.length <= 20 ? values.slice(0, 8) : undefined;
}

export async function run(model: Model, o: Options): Promise<boolean> {
  const tables: Table[] = o.split === 'dev' ? DEV : HELD_OUT;
  const done: Result[] = existsSync(o.out) ? (JSON.parse(readFileSync(o.out, 'utf8')) as { results: Result[] }).results : [];
  const load = await model.load();
  const started = Date.now();
  let finished = true;
  const [part, parts] = (o.shard ?? '0/1').split('/').map(Number) as [number, number];
  outer: for (const [i, table] of tables.entries()) {
    if (i % parts !== part) continue;
    if (o.only && table.id !== o.only) continue;
    const bench = await openTable(table);
    const columns = bench.columns.map((c) => ({
      ...c,
      unique: bench.unique(c.name),
      ...(o.samples && c.family === 'text' ? { samples: samplesOf(bench, c.name) } : {}),
    }));
    for (const c of table.cases) {
      if (done.some((d) => d.table === table.id && d.q === c.q)) continue;
      if (Date.now() - started > o.budgetMs) {
        finished = false;
        break outer;
      }
      const reply: string[] = [];
      const cost = { promptTokens: 0, cachedTokens: 0, promptMs: 0, outTokens: 0, outMs: 0 };
      const got = await interpret(c.q, columns, TODAY, {
        complete: async (messages: ChatMessage[], grammar: string) => {
          const r = await model.complete(messages, o.grammar ? grammar : '');
          reply.push(r.text);
          cost.promptTokens += r.timings.prompt_n ?? 0;
          cost.cachedTokens += r.timings.cache_n ?? 0;
          cost.promptMs += r.timings.prompt_ms ?? 0;
          cost.outTokens += r.timings.predicted_n ?? 0;
          cost.outMs += r.timings.predicted_ms ?? 0;
          return r.text;
        },
        valuesOf: async (column) => ({ values: bench.values(column), all: true }),
      });
      const s = score(c, got, bench);
      done.push({
        table: table.id, q: c.q, tags: c.tags, reply, outcome: got.kind, ...(got.kind === 'cannot' && got.byRule ? { byRule: true } : {}), ...s,
        ...(got.kind === 'plan' ? { got: canonical(got.plan, bench.columns), notes: got.notes, unused: got.unused } : {}), ...cost,
      });
      mkdirSync(dirname(o.out), { recursive: true });
      writeFileSync(o.out, JSON.stringify({ options: { ...o, out: undefined, budgetMs: undefined }, load, results: done }, null, 1));
      if (process.env.VERBOSE) console.log(s.right ? 'ok   ' : 'WRONG', `[${table.id}]`, c.q, s.right ? '' : `\n        ${reply.join('\n        ')}`);
    }
  }
  report(o.out);
  return finished;
}

const pc = (n: number, of: number) => (of === 0 ? '–' : `${n}/${of} (${((100 * n) / of).toFixed(1)}%)`);

export function report(path: string): void {
  // Several files, separated by commas, are the parts of one run.
  const files = path.split(',').map((p) => JSON.parse(readFileSync(p, 'utf8')) as { results: Result[]; load: unknown; options: unknown });
  const { load, options } = files[0]!;
  const r = files.flatMap((f) => f.results);
  const refusals = r.filter((x) => x.tags.includes('refuse'));
  const answers = r.filter((x) => !x.tags.includes('refuse'));
  const count = (list: Result[], f: (x: Result) => boolean) => pc(list.filter(f).length, list.length);
  const sum = (f: (x: Result) => number) => r.reduce((n, x) => n + f(x), 0);
  console.log(JSON.stringify({ options, load }));
  console.log(`valid plan or refusal: ${count(r, (x) => x.valid)}`);
  console.log(`right overall:         ${count(r, (x) => x.right)}`);
  console.log(`  answerable, exact:   ${count(answers, (x) => x.exact)}`);
  console.log(`  answerable, rows:    ${count(answers, (x) => x.right)}   the model's own plan: ${count(answers, (x) => x.rightUnlinked)}`);
  console.log(`  wrongly refused:     ${count(answers, (x) => x.outcome === 'cannot')}`);
  console.log(`  refused correctly:   ${count(refusals, (x) => x.right)}, of which by rule, not by the model: ${refusals.filter((x) => x.byRule).length}`);
  for (const tag of [...new Set(r.flatMap((x) => x.tags))].sort()) {
    const list = r.filter((x) => x.tags.includes(tag));
    console.log(`    ${tag.padEnd(10)} ${count(list, (x) => x.right)}`);
  }
  console.log(`retries: ${r.filter((x) => x.reply.length > 1).length}`);
  const ms = r.filter((x) => !x.byRule).map((x) => x.promptMs + x.outMs).sort((a, b) => a - b);
  console.log(
    `per question: median ${(ms[Math.floor(ms.length / 2)]! / 1000).toFixed(1)} s; prompt ${(sum((x) => x.promptTokens) / (sum((x) => x.promptMs) / 1000)).toFixed(1)} tok/s, ` +
      `reply ${(sum((x) => x.outTokens) / (sum((x) => x.outMs) / 1000)).toFixed(1)} tok/s; ${(sum((x) => x.outTokens) / ms.length).toFixed(0)} tokens out on average`,
  );
}
