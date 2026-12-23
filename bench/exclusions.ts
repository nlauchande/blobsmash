/**
 * Marks the runs that overlap a time when the machine is known to have been busy with
 * something else (results/exclusions.json). Goes by the clock, never by the timings.
 * The runs stay in the raw file, marked; the report leaves them out and lists them.
 *
 *   node bench/exclusions.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Exclusions {
  why: string;
  margin_seconds: number;
  windows: { from: string; to: string }[];
}

/**
 * For each run, whether it overlaps a window. The first runs didn't record when they ended. The latest that can
 * have been: 3 seconds before the next run started (run.ts waits that long), or the time limit for a run.
 */
export function overlaps(runs: { started: string; ended?: string }[], { windows, margin_seconds }: Exclusions): boolean[] {
  return runs.map((run, i) => {
    const start = Date.parse(run.started);
    const next = runs[i + 1] ? Date.parse(runs[i + 1]!.started) - 3000 : Infinity;
    const end = run.ended ? Date.parse(run.ended) : Math.min(next, start + 480_000);
    return windows.some(({ from, to }) => start <= Date.parse(to) + margin_seconds * 1000 && end >= Date.parse(from) - margin_seconds * 1000);
  });
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const file = (name: string) => join(import.meta.dirname, 'results', name);
  const runs = readFileSync(file('runs.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
  const out = overlaps(runs, JSON.parse(readFileSync(file('exclusions.json'), 'utf8')));
  writeFileSync(file('runs.jsonl'), runs.map(({ lines, excluded: _, ...run }, i) => JSON.stringify({ ...run, ...(out[i] ? { excluded: true } : {}), lines }) + '\n').join(''));
  runs.forEach((run, i) => out[i] && console.log(`excluded: ${run.started} ${run.engine} ${run.task} ${run.rows}${run.discarded ? ' (already discarded for noise)' : ''}`));
}
