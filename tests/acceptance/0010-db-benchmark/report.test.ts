import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { overlaps } from '../../../bench/exclusions';
import { buildReport, checkAnswers, readInputs, type Inputs } from '../../../bench/report';
import { RULES } from '../../../bench/run';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../../../bench', file), 'utf8');
const inputs = () => readInputs(RULES);
const firstAnswer = (of: Inputs, engine: string) => {
  const run = of.runs.find((r) => r.engine === engine && !r.discarded && !r.excluded)!;
  return { run, answer: run.lines.find((l) => l.event === 'answer')! };
};

describe('the report', () => {
  it('is built from the raw runs: rebuilding it gives the committed page and charts', () => {
    const { page, charts } = buildReport(inputs());
    expect(read('RESULTS.md')).toBe(page);
    expect(Object.keys(charts)).toHaveLength(2);
    for (const [name, svg] of Object.entries(charts)) expect(read(`results/${name}`), name).toBe(svg);
  });

  it('follows the raw file: other timings give another page', () => {
    const changed = inputs();
    for (const run of changed.runs) for (const line of run.lines) if (line.seconds) line.seconds *= 2;
    expect(buildReport(changed).page).not.toBe(read('RESULTS.md'));
  });

  it('has at least three kept runs of every engine, task and size, none noisier than the rule', () => {
    const count = new Map<string, number>();
    for (const run of inputs().runs) {
      expect(run.discarded).toBe(run.foreign_cpu_share > RULES.foreign || run.steal_share > RULES.steal);
      const key = `${run.engine} ${run.task} ${run.rows}`;
      if (!run.discarded && !run.excluded) count.set(key, (count.get(key) ?? 0) + 1);
    }
    expect(count.size).toBe(6 * 2 * 2);
    expect(Math.min(...count.values())).toBeGreaterThanOrEqual(3);
  });

  it('excludes every run that overlaps a time the machine was busy, and only those, and lists them', () => {
    const { runs, exclusions } = inputs();
    expect(runs.map((r) => r.excluded === true)).toEqual(overlaps(runs, exclusions));
    for (const run of runs.filter((r) => r.excluded)) expect(read('RESULTS.md')).toContain(`started ${run.started.slice(11, 19)}`);
  });

  it('leaves discarded runs out', () => {
    const noisy = inputs();
    const { run } = firstAnswer(noisy, 'pandas');
    const extra = structuredClone(run);
    extra.discarded = true;
    for (const line of extra.lines) if (line.seconds) line.seconds = 987_654;
    noisy.runs.push(extra);
    expect(buildReport(noisy).page).not.toContain('987654');
  });

  it('stops at a wrong answer', () => {
    expect(() => checkAnswers(inputs())).not.toThrow();
    const wrong = inputs();
    firstAnswer(wrong, 'polars').answer.check![0]! *= 1.00001;
    expect(() => buildReport(wrong)).toThrow(/Different answers|Not the published answer/);
    const short = inputs();
    firstAnswer(short, 'blobsmash').answer.out_rows! -= 1;
    expect(() => buildReport(short)).toThrow(/Different answers|Not the published answer/);
  });

  it('shows a failure as a failure, never as a time', () => {
    const failing = inputs();
    for (const run of failing.runs.filter((r) => r.engine === 'pandas' && r.task === 'groupby' && r.rows === 1e6)) {
      run.lines = run.lines.filter((l) => l.question !== 'sum v1 by id1');
      run.lines.push({ event: 'failed', question: 'sum v1 by id1', run: 1, error: 'made up for this test' });
    }
    const { page } = buildReport(failing);
    expect(page).toContain('made up for this test');
    expect(page).toMatch(/\| sum v1 by id1 \|[^|]*\| \*\*failed\*\* in 3 of 3 \|/);
  });

  it('says what was measured, and that Blobsmash has no groupby screen', () => {
    const top = read('RESULTS.md').slice(0, 900);
    expect(top).toContain('SQL on Blobsmash’s query engine'.replace('’', "'"));
    expect(top).toContain('Blobsmash has no groupby screen');
  });
});
