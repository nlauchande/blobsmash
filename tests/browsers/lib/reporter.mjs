// Writes one column's results as JSON: one record per check, over all its repeats.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const plain = (text) => String(text).replace(/\u001b\[[\d;]*m/g, '');

export default class {
  checks = new Map();
  version = '';

  onTestEnd(test, result) {
    // Older Playwright keeps a run's annotations on the test, newer on the result.
    const all = [...test.annotations, ...(result.annotations ?? [])];
    const note = (type) => all.find((a) => a.type === type)?.description;
    const run = { status: 'works', seconds: Math.round(result.duration / 100) / 10 };
    if (result.status !== 'passed') Object.assign(run, { status: 'broken', error: plain(result.error?.message ?? result.status).slice(0, 1500) });
    else if (note('limit')) Object.assign(run, { status: 'not testable', reason: note('limit') });
    else if (note('known')) Object.assign(run, { status: 'known break', known: note('known'), error: plain(note('error')) });
    if (note('note')) run.note = note('note');
    this.version ||= note('version') ?? '';
    const id = note('id');
    if (!this.checks.has(id)) this.checks.set(id, { id, title: test.title, runs: [] });
    this.checks.get(id).runs.push(run);
  }

  onEnd() {
    const file = process.env.CHECKS_RESULTS;
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ column: process.env.CHECKS_COLUMN, version: this.version, checks: [...this.checks.values()] }, null, 1));
  }
}
