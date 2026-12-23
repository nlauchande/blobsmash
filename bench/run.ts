/**
 * Runs the benchmark and adds each run to results/runs.jsonl.
 *
 *   node bench/run.ts --data <folder> --python <python> [--repeats 3] [--lock <file>]
 *                     [--rows 1e6,1e7] [--tasks groupby,join] [--engines blobsmash,...]
 *   node bench/run.ts --verify ...   (same options: fingerprints, no timings)
 *
 * One run = one new process for one engine, task and size, on an otherwise idle
 * machine. The rules for waiting, timeouts and discarding are fixed here, in RULES,
 * and none of them looks at the timings.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmdirSync } from 'node:fs';
import { cpus, loadavg, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fingerprintQueries } from '#bench/fingerprint';
import { joinNames, sci } from '#bench/generate';

export const RULES = {
  /** Before a run: other programs use less than this share of the machine for 3 seconds. */
  idle: 0.03,
  /** How long to wait for that before giving up on the run (nothing is recorded). */
  wait_seconds: 180,
  /** After a run: discarded if other programs used more than this share of the machine during it. */
  foreign: 0.05,
  /** ...or if the host took away more than this share of the machine (steal time). */
  steal: 0.02,
  /** A run still going after this long is stopped and recorded as timed out. */
  timeout_seconds: 480,
};

type Task = 'groupby' | 'join';

const PYTHON = join(import.meta.dirname, 'engines', 'run.py');
export const ENGINES: Record<string, { script: string; args: string[]; env: Record<string, string> }> = {
  blobsmash: { script: 'blobsmash.ts', args: [], env: {} },
  pandas: { script: 'run.py', args: ['pandas'], env: {} },
  polars: { script: 'run.py', args: ['polars'], env: {} },
  'polars-1t': { script: 'run.py', args: ['polars'], env: { POLARS_MAX_THREADS: '1' } },
  duckdb: { script: 'run.py', args: ['duckdb'], env: {} },
  'duckdb-1t': { script: 'run.py', args: ['duckdb'], env: { BENCH_THREADS: '1' } },
};

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Machine-wide CPU time so far, in seconds: used by programs, taken by the host, and in all. */
function cpuTimes() {
  const [user, nice, system, idle, iowait, irq, softirq, steal] = readFileSync('/proc/stat', 'utf8')
    .split('\n')[0]!
    .split(/\s+/)
    .slice(1, 9)
    .map((ticks) => Number(ticks) / 100) as [number, number, number, number, number, number, number, number];
  const busy = user + nice + system + irq + softirq;
  return { busy, steal, all: busy + steal + idle + iowait };
}

async function idleMachine(): Promise<boolean> {
  const deadline = Date.now() + RULES.wait_seconds * 1000;
  while (Date.now() < deadline) {
    const before = cpuTimes();
    await sleep(3000);
    const after = cpuTimes();
    if ((after.busy - before.busy) / (after.all - before.all) < RULES.idle) return true;
  }
  return false;
}

const files = (task: Task, rows: number) =>
  (task === 'groupby' ? [`G1_${sci(rows)}_1e2_0_0`] : Object.values(joinNames(rows))).map((name) => `${name}.csv`);

async function one(engine: string, task: Task, rows: number, options: Options) {
  const { script, args, env } = ENGINES[engine]!;
  // Read the files once so that every engine finds them in the page cache.
  spawnSync('cat', files(task, rows).map((f) => join(options.data, f)), { stdio: ['ignore', 'ignore', 'inherit'] });
  if (!options.verify && !(await idleMachine())) {
    console.log(`${engine} ${task} ${sci(rows)}: the machine is busy, not run`);
    return;
  }

  // A control group counts the CPU time of the run and all its children, whoever starts them.
  const group = `/sys/fs/cgroup/cpuacct/blobsmash-bench-${process.pid}`;
  mkdirSync(group);
  const command = script.endsWith('.py') ? [options.python, PYTHON] : [process.execPath, join(import.meta.dirname, 'engines', script)];
  const started = new Date().toISOString();
  const load_average = loadavg();
  const before = cpuTimes();
  const child = spawn('sh', ['-c', `echo $$ > ${group}/tasks && exec "$@"`, 'sh', ...command, ...args, task, sci(rows), options.data], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env, ...(options.verify && { FINGERPRINTS: JSON.stringify(fingerprintQueries(task)) }) },
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  let timed_out = false;
  const stopAll = () => {
    for (const pid of readFileSync(`${group}/tasks`, 'utf8').split('\n').filter(Boolean)) {
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {
        // It ended by itself in the meantime.
      }
    }
  };
  const timer = setTimeout(() => {
    timed_out = true;
    stopAll();
  }, RULES.timeout_seconds * 1000);
  const [exit_code, signal] = await new Promise<[number | null, string | null]>((done) => child.on('close', (c, s) => done([c, s])));
  clearTimeout(timer);
  const after = cpuTimes();
  const own = Number(readFileSync(`${group}/cpuacct.usage`, 'utf8')) / 1e9;
  stopAll();
  await sleep(200);
  rmdirSync(group);

  const wall = after.all - before.all;
  const foreign = Math.max(0, (after.busy - before.busy - own) / wall);
  const steal = (after.steal - before.steal) / wall;
  const lines = out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Record<string, unknown>);
  const run = {
    engine,
    task,
    rows,
    started,
    load_average,
    foreign_cpu_share: Number(foreign.toFixed(4)),
    steal_share: Number(steal.toFixed(4)),
    own_cpu_seconds: Number(own.toFixed(2)),
    discarded: !options.verify && (foreign > RULES.foreign || steal > RULES.steal),
    ...(timed_out ? { timed_out } : {}),
    ...((exit_code || signal) && !timed_out ? { exit_code, signal, stderr: err.trim().split('\n').slice(-3).join('\n') } : {}),
    lines,
  };
  mkdirSync(join(import.meta.dirname, 'results'), { recursive: true });
  appendFileSync(join(import.meta.dirname, 'results', options.verify ? 'fingerprints.jsonl' : 'runs.jsonl'), JSON.stringify(run) + '\n');
  const answers = lines.filter((l) => l.event === 'answer');
  const total = answers.reduce((sum, l) => sum + Number(l.seconds), 0);
  console.log(
    `${engine} ${task} ${sci(rows)}: ${answers.length} answers, ${total.toFixed(1)} s, other CPU ${(foreign * 100).toFixed(1)}%` +
      (run.discarded ? ', DISCARDED' : '') +
      (timed_out ? ', TIMED OUT' : '') +
      (exit_code || signal ? `, exit ${exit_code ?? signal}` : '') +
      lines.filter((l) => l.event === 'failed').map((l) => `\n  failed: ${l.question}: ${l.error}`).join(''),
  );
}

interface Options {
  data: string;
  python: string;
  verify: boolean;
}

function machine() {
  const info = readFileSync('/proc/cpuinfo', 'utf8');
  return {
    cpu: /model name\s*:\s*(.*)/.exec(info)?.[1],
    cores: cpus().length,
    memory_gb: Number((totalmem() / 1024 ** 3).toFixed(1)),
    kernel: release(),
    node: process.version,
  };
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({
    options: {
      data: { type: 'string' },
      python: { type: 'string', default: 'python3' },
      repeats: { type: 'string', default: '3' },
      rows: { type: 'string', default: '1e6,1e7' },
      tasks: { type: 'string', default: 'groupby,join' },
      engines: { type: 'string', default: Object.keys(ENGINES).join(',') },
      lock: { type: 'string' },
      verify: { type: 'boolean', default: false },
      one: { type: 'boolean', default: false },
      machine: { type: 'boolean', default: false },
    },
  });
  if (values.machine) {
    console.log(JSON.stringify(machine(), null, 2));
  } else if (!values.data) {
    throw new Error('--data <folder> is needed: where bench/generate.ts put the files');
  } else if (values.one) {
    await one(values.engines, values.tasks as Task, Number(values.rows), values as Options);
  } else {
    const engines = values.engines.split(',');
    for (let repeat = 0; repeat < (values.verify ? 1 : Number(values.repeats)); repeat++) {
      for (const rows of values.rows.split(',')) {
        for (const task of values.tasks.split(',')) {
          // A different engine goes first each time, so none always follows the same one.
          const order = engines.map((_, i) => engines[(i + repeat) % engines.length]!);
          for (const engine of order) {
            const self = [process.execPath, import.meta.filename, '--one', '--data', values.data, '--python', values.python];
            const command = [...self, '--rows', rows, '--tasks', task, '--engines', engine, ...(values.verify ? ['--verify'] : [])];
            const locked = values.lock ? ['flock', '-x', values.lock, ...command] : command;
            spawnSync(locked[0]!, locked.slice(1), { stdio: 'inherit' });
          }
        }
      }
    }
  }
}
