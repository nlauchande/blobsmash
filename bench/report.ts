/**
 * Writes RESULTS.md and its charts from the raw runs. Nothing on that page is typed
 * by hand: every number comes from results/, and a test rebuilds the page to check.
 *
 *   node bench/report.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chart } from '#bench/chart';
import type { Exclusions } from '#bench/exclusions';
import { sci } from '#bench/generate';
import type { RULES } from '#bench/run';

export type Task = 'groupby' | 'join';

export interface Run {
  engine: string;
  task: Task;
  rows: number;
  started: string;
  /** Which start of the machine it ran in. */
  boot: string;
  cpu: string;
  load_average: number[];
  foreign_cpu_share: number;
  steal_share: number;
  own_cpu_seconds: number;
  discarded: boolean;
  /** Overlaps a time in exclusions.json. */
  excluded?: true;
  timed_out?: boolean;
  exit_code?: number | null;
  signal?: string | null;
  lines: Line[];
}
export interface Line {
  event: string;
  question?: string;
  run?: number;
  seconds?: number;
  out_rows?: number;
  out_cols?: number;
  check?: number[];
  fingerprint?: number[];
  error?: string;
  worked?: boolean;
  version?: string;
  threads?: number;
  browser?: string;
  boot_seconds?: number;
  memory_limit?: string;
}
export interface Reference {
  commit: string;
  source: string;
  questions: Record<Task, { question: string; published_1e7: { rows: number; check: number[] } }[]>;
}
export interface Machine {
  cpu: string;
  cores: number;
  memory_gb: number;
  kernel: string;
  node: string;
}
export interface Inputs {
  runs: Run[];
  fingerprints: Run[];
  machine: Machine;
  reference: Reference;
  rules: typeof RULES;
  exclusions: Exclusions;
}

const NAMES: Record<string, string> = {
  blobsmash: 'Blobsmash',
  pandas: 'pandas',
  polars: 'Polars',
  'polars-1t': 'Polars, 1 thread',
  duckdb: 'DuckDB',
  'duckdb-1t': 'DuckDB, 1 thread',
};
const ENGINES = Object.keys(NAMES);
const TASKS = ['groupby', 'join'] as const;
const TIMES = [2, 1] as const;
const ordinal = { 1: 'First', 2: 'Second' } as const;
export const TOLERANCE = 1e-6;

export interface Cell {
  median: number;
  low: number;
  high: number;
  n: number;
}

const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  return (v[Math.floor((v.length - 1) / 2)]! + v[Math.ceil((v.length - 1) / 2)]!) / 2;
};
const cellOf = (values: number[]): Cell | undefined =>
  values.length ? { median: median(values), low: Math.min(...values), high: Math.max(...values), n: values.length } : undefined;
const geomean = (values: number[]) => Math.exp(values.reduce((sum, v) => sum + Math.log(v), 0) / values.length);

export const seconds = (s: number) => (s < 0.9995 ? s.toFixed(3) : s < 99.95 ? s.toFixed(2) : s.toFixed(0));
const times = (r: number) => (r < 9.95 ? r.toFixed(1) : r.toFixed(0));
const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const table = (head: string[], rows: string[][]) =>
  [head, head.map((_, i) => (i ? '--:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** Equal within the tolerance, or within the rounding of a published figure (three decimals). */
const same = (a: number[], b: number[], rounding = 0) =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= TOLERANCE * Math.max(Math.abs(v), Math.abs(b[i]!)) + rounding);

/** Throws unless every engine gave the same answer to every question. */
export function checkAnswers({ runs, fingerprints, reference }: Inputs): { answers: number; compared: number; prints: number } {
  let answers = 0;
  let prints = 0;
  const first = new Map<string, Line>();
  for (const run of [...runs, ...fingerprints]) {
    for (const line of run.lines.filter((l) => l.event === 'answer')) {
      const place = `${run.engine}, ${run.task} ${sci(run.rows)}, ${line.question}`;
      const key = `${run.task} ${run.rows} ${line.question}`;
      const other = first.get(key);
      if (!other) first.set(key, line);
      else if (line.out_rows !== other.out_rows || line.out_cols !== other.out_cols || !same(line.check!, other.check!)) {
        throw new Error(`Different answers: ${place}: ${JSON.stringify(line)} against ${JSON.stringify(other)}`);
      }
      const published = reference.questions[run.task].find((q) => q.question === line.question)!.published_1e7;
      if (run.rows === 1e7 && (line.out_rows !== published.rows || !same(line.check!, published.check, 0.0005))) {
        throw new Error(`Not the published answer: ${place}: ${JSON.stringify(line)} against ${JSON.stringify(published)}`);
      }
      answers++;
    }
  }
  const printed = new Map<string, number[]>();
  for (const run of fingerprints) {
    for (const line of run.lines.filter((l) => l.fingerprint)) {
      const key = `${run.task} ${run.rows} ${line.question}`;
      const other = printed.get(key);
      if (!other) printed.set(key, line.fingerprint!);
      else if (!same(line.fingerprint!, other)) throw new Error(`Different fingerprints: ${run.engine}, ${key}`);
      prints++;
    }
  }
  return { answers, compared: first.size, prints };
}

export function buildReport(inputs: Inputs): { page: string; charts: Record<string, string> } {
  const { runs, fingerprints, machine, reference, rules, exclusions } = inputs;
  const checked = checkAnswers(inputs);
  const kept = runs.filter((r) => !r.discarded && !r.excluded);
  const excluded = runs.filter((r) => r.excluded);
  const discarded = runs.length - kept.length - excluded.length;
  const sizes = [...new Set(kept.map((r) => r.rows))].sort((a, b) => b - a);
  const biggest = sizes[0]!;

  const of = (engine: string, task: Task, rows: number) => kept.filter((r) => r.engine === engine && r.task === task && r.rows === rows);
  /** A question counts for an engine only if none of its runs failed it. */
  const cell = (engine: string, task: Task, rows: number, question: string, run: number): Cell | undefined => {
    const all = of(engine, task, rows);
    const found = all.flatMap((r) => r.lines.filter((l) => l.event === 'answer' && l.question === question && l.run === run));
    return found.length === all.length ? cellOf(found.map((l) => l.seconds!)) : undefined;
  };
  const failures = (engine: string, task: Task, rows: number, question?: string) =>
    of(engine, task, rows).flatMap((r) => {
      const failed = r.lines.filter((l) => l.event === 'failed' && (!question || l.question === question));
      if (!r.timed_out && !r.exit_code && !r.signal) return failed;
      // The process ended early: every question it never answered failed with it.
      const missing = reference.questions[r.task]
        .filter((q) => (!question || q.question === question) && !r.lines.some((l) => l.question === q.question && (l.run === 2 || l.event === 'failed')))
        .map((q): Line => ({ event: 'failed', question: q.question, error: r.timed_out ? 'timed out' : 'the process ended' }));
      return [...failed, ...missing];
    });
  /** Questions both engines finished, and how long Blobsmash took relative to the other. */
  const against = (engine: string, task: Task, rows: number, run: number) => {
    const ratios = reference.questions[task].flatMap(({ question }) => {
      const mine = cell('blobsmash', task, rows, question, run);
      const theirs = cell(engine, task, rows, question, run);
      return mine && theirs ? [mine.median / theirs.median] : [];
    });
    return ratios.length ? { ratio: geomean(ratios), low: Math.min(...ratios), high: Math.max(...ratios), faster: ratios.filter((r) => r < 1).length, of: ratios.length } : undefined;
  };

  /** How far apart the runs of one question are: slowest over fastest, for the typical question. */
  const spread = (task: Task) =>
    median(ENGINES.flatMap((e) => reference.questions[task].flatMap(({ question }) => cell(e, task, biggest, question, 2) ?? [])).map((c) => c.high / c.low));

  const loaded = (engine: string) => kept.filter((r) => r.engine === engine).flatMap((r) => r.lines.filter((l) => l.event === 'loaded'));
  const only = (values: unknown[]) => {
    const all = [...new Set(values)];
    if (all.length !== 1) throw new Error(`Expected one value over all runs, got ${JSON.stringify(all)}`);
    return String(all[0]);
  };
  const version = (engine: string) => only(loaded(engine).map((l) => l.version)).replace(/^v/, '');
  const threads = (engine: string) => only(loaded(engine).map((l) => l.threads));

  const compare = (engine: string, task: Task, rows: number) => {
    const second = against(engine, task, rows, 2);
    if (!second) return `no question was finished by both Blobsmash and ${NAMES[engine]}`;
    const { ratio } = second;
    const verb =
      ratio >= 1.05
        ? `took **${times(ratio)} times as long** as ${NAMES[engine]}`
        : ratio <= 0.95
          ? `was **${times(1 / ratio)} times as fast** as ${NAMES[engine]}`
          : `took **about as long** as ${NAMES[engine]}`;
    return `${verb}; faster on ${second.faster} of ${second.of}, and by question its time was ${second.low.toFixed(2)} to ${second.high.toFixed(2)} times the other's`;
  };
  const headline = TASKS.map((task) => {
    const asked = reference.questions[task].length;
    const which = [...new Set(failures('blobsmash', task, biggest).map((l) => l.question!))];
    const failed = which.length;
    const finished =
      failed === 0 ? `Blobsmash finished all ${asked} questions` : `Blobsmash **failed ${failed} of ${asked} questions** (${list(which)}): see [Failures](#failures)`;
    const lines = ['pandas', 'polars-1t', 'polars', 'duckdb-1t'].map((e) => `  - ${compare(e, task, biggest)}`);
    return failed === asked
      ? `- **${task}, ${sci(biggest)} rows:** ${finished}. There is nothing to compare.`
      : `- **${task}, ${sci(biggest)} rows:** ${finished}. ${failed ? 'On the ones it finished, it' : 'It'}:\n${lines.join('\n')}`;
  });

  const show = (engine: string, task: Task, rows: number, question: string, run: number) => {
    const c = cell(engine, task, rows, question, run);
    if (c) return `${seconds(c.median)} (${seconds(c.low)}–${seconds(c.high)})`;
    const bad = failures(engine, task, rows, question).length;
    return bad ? `**failed** in ${bad} of ${of(engine, task, rows).length}` : 'not run';
  };
  const timings = (task: Task, rows: number, run: 1 | 2) =>
    `**${ordinal[run]} time**, in seconds: median (lowest–highest)\n\n` +
    table(
      ['Question', ...ENGINES.map((e) => NAMES[e]!)],
      reference.questions[task].map(({ question }) => [question, ...ENGINES.map((e) => show(e, task, rows, question, run))]),
    );

  const others = ENGINES.filter((e) => e !== 'blobsmash');
  const ratioTable = table(
    ['', ...others.map((e) => NAMES[e]!)],
    sizes.flatMap((rows) =>
      TASKS.flatMap((task) =>
        TIMES.map((run) => [
          `${task} ${sci(rows)}, ${ordinal[run].toLowerCase()} time`,
          ...others.map((e) => {
            const r = against(e, task, rows, run);
            return r ? `${r.ratio.toFixed(2)} (${r.faster} of ${r.of})` : '–';
          }),
        ]),
      ),
    ),
  );

  const loads = table(
    ['Data', ...ENGINES.map((e) => NAMES[e]!)],
    sizes.flatMap((rows) =>
      TASKS.map((task) => [
        `${task} ${sci(rows)}`,
        ...ENGINES.map((e) => {
          const c = cellOf(of(e, task, rows).flatMap((r) => r.lines.filter((l) => l.event === 'loaded').map((l) => l.seconds!)));
          return c ? `${seconds(c.median)} (${seconds(c.low)}–${seconds(c.high)})` : 'failed';
        }),
      ]),
    ),
  );
  const boot = cellOf(loaded('blobsmash').map((l) => l.boot_seconds!))!;

  const failed = ENGINES.flatMap((engine) =>
    sizes.flatMap((rows) =>
      TASKS.flatMap((task) =>
        reference.questions[task].flatMap(({ question }) => {
          const all = failures(engine, task, rows, question);
          const messages = [...new Set(all.map((l) => l.error))].join('; ').replace(/\|/g, '\\|');
          const alone = of(engine, task, rows).flatMap((r) => r.lines.filter((l) => l.event === 'alone' && l.question === question));
          const retried = alone.length ? `${alone.filter((l) => l.worked).length} of ${alone.length}` : '–';
          return all.length ? [[`${NAMES[engine]}, ${task} ${sci(rows)}, ${question}`, `${all.length} of ${of(engine, task, rows).length}`, retried, messages]] : [];
        }),
      ),
    ),
  );

  const repeats = kept.length ? [...new Set(sizes.flatMap((rows) => TASKS.flatMap((t) => ENGINES.map((e) => of(e, t, rows).length))))].sort() : [];
  const charts: Record<string, string> = {};
  for (const task of TASKS) {
    charts[`${task}-${sci(biggest)}.svg`] = chart({
      title: `${task}, ${sci(biggest)} rows: second time each question was asked`,
      questions: reference.questions[task].map((q) => q.question),
      cell: (engine, question) => cell(engine, task, biggest, question, 2),
      names: { ...NAMES, polars: `Polars, ${threads('polars')} threads` },
    });
  }
  const figure = (task: Task) =>
    `![${task} at ${sci(biggest)} rows, on a log scale. The same numbers are in the tables below.](results/${task}-${sci(biggest)}.svg)`;
  const days = [...new Set(kept.map((r) => r.started.slice(0, 10)))].sort();

  if (only(kept.map((r) => r.cpu)) !== machine.cpu) throw new Error('machine.json describes another machine');
  const boots = new Set(kept.map((r) => r.boot)).size;

  const exclusionNote = excluded.length
    ? `- **Exclusions:** ${exclusions.why}
  Times: ${list(exclusions.windows.map((w) => `${w.from.slice(11, 19)} to ${w.to.slice(11, 19)} UTC`))}, widened by ${exclusions.margin_seconds} seconds on both sides. Runs removed:
${excluded.map((r) => `  - ${NAMES[r.engine]}, ${r.task} ${sci(r.rows)}, started ${r.started.slice(11, 19)}${r.discarded ? ' (also over the noise limit)' : ''}`).join('\n')}
`
    : '';

  const page = `<!-- Written by bench/report.ts from bench/results/. Don't edit it by hand. -->
# Blobsmash's engine on the H2O.ai db-benchmark

**What this measures.** SQL on Blobsmash's query engine in a browser tab, against pandas and
Polars running natively on the same machine. Blobsmash has no groupby screen: these are not
things you can click on the site today. The engine is DuckDB compiled to WebAssembly, set up
exactly as the site sets it up. This is not an official db-benchmark result.

## What the numbers say

Each line below is about the second time a question was asked. The "times" figures are geometric
means over the questions both engines finished.

${headline.join('\n')}

Blobsmash runs on one thread. "Polars" is Polars as people get it, with ${threads('polars')} threads on this machine.
"DuckDB, 1 thread" is the same version of the engine Blobsmash uses, running natively, so that
line compares the engine with itself, in a browser tab and out of it.

**Read small differences as no difference.** This is a shared virtual machine, and the slowest of a question's
${repeats.join(' or ')} runs typically took ${spread('groupby').toFixed(2)} times as long as its fastest in groupby, ${spread('join').toFixed(2)} in join (${sci(biggest)} rows, second time).

${figure('groupby')}

${figure('join')}

## Ratios

Blobsmash's time divided by the other engine's: **above 1, Blobsmash is slower**. Geometric mean
over the questions both finished, then on how many of those Blobsmash was faster.

${ratioTable}

## Timings

${sizes
  .flatMap((rows) =>
    TASKS.map(
      (task) =>
        `### ${task}, ${sci(rows)} rows\n\n${
          task === 'join' && rows < 1e7
            ? 'The reference has no join data this small. Here its small table keeps 10 rows (it would have 1), so this size is ours.\n\n'
            : ''
        }${TIMES.map((run) => timings(task, rows, run)).join('\n\n')}`,
    ),
  )
  .join('\n\n')}

## Failures

${failed.length ? table(['Where', 'Runs it failed in', 'Worked when asked alone', 'Message'], failed) : 'None: every engine finished every question in every run.'}

After a failure in Blobsmash the question is asked once more, alone in a new browser, to see if the
questions before it were to blame; that try is never timed. The next question starts in a new browser with the files opened
again. The reference would have lost every later question instead.

## Loading the files

Not part of any timing above. In seconds, from CSV files already in the system's file cache.

${loads}

Starting Blobsmash's engine in a new browser took another ${seconds(boot.median)} s (${seconds(boot.low)}–${seconds(boot.high)}),
with the site served from the same machine; over a network the first visit also has to download it.
These columns are not one contest: each engine loads the way the reference (or, for DuckDB,
Blobsmash) does. pandas and Polars also turn text ids into categories here, and Polars writes a
memory-mapped file that its questions then read.

## How it was run

- **Machine:** ${machine.cpu}, ${machine.cores} cores, ${machine.memory_gb} GB of memory, no swap, Linux ${machine.kernel}. A cloud
  virtual machine, not dedicated hardware. Run on ${list(days)},
  ${boots === 1 ? 'all without a restart of the machine in between' : `over ${boots} starts of the machine (the "boot" of each run is in the raw file)`}.
- **Versions:** ${only(loaded('blobsmash').map((l) => l.browser))} (headless) with DuckDB-WASM's DuckDB ${version('blobsmash')}
  (memory limit ${only(loaded('blobsmash').map((l) => l.memory_limit))}); pandas ${version('pandas')}; Polars ${version('polars')}; native DuckDB ${version('duckdb')}.
- **Questions and data:** from [duckdblabs/db-benchmark](${reference.source}/tree/${reference.commit})
  at \`${reference.commit.slice(0, 10)}\`. pandas and Polars run its code line for line; DuckDB and Blobsmash run its SQL.
  The data is K = 1e2, no missing values, unsorted.
- **Runs:** ${kept.length} kept (${list(repeats.map(String))} for each engine, task and size), ${discarded} discarded for noise,
  ${excluded.length} excluded. Each is a new process that
  asks every question twice, in order. The
  engines took turns; later the engine, task and size with the fewest kept runs went next.
- **Noise:** a run started only when other programs used under ${percent(rules.idle)} of the CPU for 3 seconds, and was
  discarded if they used over ${percent(rules.foreign)} during it or the host took over ${percent(rules.steal)}. In the kept runs the most
  was ${percent(Math.max(...kept.map((r) => r.foreign_cpu_share)))} and ${percent(Math.max(...kept.map((r) => r.steal_share)))}. The one-minute load average at the start of a run was
  ${Math.min(...kept.map((r) => r.load_average[0]!)).toFixed(2)} to ${Math.max(...kept.map((r) => r.load_average[0]!)).toFixed(2)}; it still counts the run before, which is why the rule uses CPU time instead.
${exclusionNote}- **Answers:** all ${checked.answers} answers were compared, ${checked.compared} different questions over both sizes. Row and column counts are equal
  and the reference's checksums agree within ${TOLERANCE} (relative) between all engines, and at 1e7 rows with
  the answers the reference publishes. Separate untimed runs also compared ${checked.prints} fingerprints, in which
  every value is weighted by every key of its row${fingerprints.some((r) => r.lines.some((l) => l.event === 'failed')) ? ' (Blobsmash’s failures above are missing there too)' : ''}.

## Where this differs from the reference

- **Hardware.** The reference publishes on much bigger machines. Don't compare these seconds with its page.
- **DuckDB's tables.** The reference gives DuckDB hand-written column types: enums for repeated text
  ids, and in groupby 32-bit numbers. Blobsmash opens a CSV and lets DuckDB work the types out (text, 64-bit numbers), so
  that is what is timed, in the browser and natively. Native DuckDB here is a yardstick for
  the browser, not DuckDB at its best.
- **DuckDB's version.** ${version('duckdb')}, to match the one in Blobsmash. The reference has a newer one.
- **What "done" means in the browser.** As the reference does for DuckDB, the answer is written in full to
  a table inside the engine, then its rows are counted. It is not sent to the page or drawn, which would
  take longer. pandas and Polars build the answer in memory as a data frame.
- **Timer.** Inside the page, around the calls, so the wait for the engine's worker counts and the test
  driver doesn't. Browsers round this clock to 0.1 ms.
- **Process.** As in the reference, one process per engine, task and size. Loading is timed apart.
- **Time limit.** ${rules.timeout_seconds / 60} minutes a run, where the reference allows 10 at 1e7 rows.
- **The generator.** Ported from R with R's own random numbers and the reference's seed, so the 1e7 data gives the
  reference's published answers.
- **Joins at 1e6 rows** are not in the reference (see above).

Raw runs: [results/runs.jsonl](results/runs.jsonl) and [results/fingerprints.jsonl](results/fingerprints.jsonl).
How to run it yourself: [README.md](README.md).
`;
  return { page, charts };
}

export function readInputs(rules: typeof RULES): Inputs {
  const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8');
  const lines = (file: string) => read(file).trimEnd().split('\n').map((line) => JSON.parse(line) as Run);
  return {
    runs: lines('results/runs.jsonl'),
    fingerprints: lines('results/fingerprints.jsonl'),
    machine: JSON.parse(read('results/machine.json')) as Machine,
    reference: JSON.parse(read('reference.json')) as Reference,
    rules,
    exclusions: JSON.parse(read('results/exclusions.json')) as Exclusions,
  };
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const { RULES } = await import('#bench/run');
  const { page, charts } = buildReport(readInputs(RULES));
  writeFileSync(join(import.meta.dirname, 'RESULTS.md'), page);
  for (const [name, svg] of Object.entries(charts)) writeFileSync(join(import.meta.dirname, 'results', name), svg);
  console.log(`RESULTS.md and ${Object.keys(charts).length} charts written`);
}
