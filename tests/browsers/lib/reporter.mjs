// Writes one browser's results as JSON: one record per check, over all its repeats.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const note = (test, type) => test.annotations.find((a) => a.type === type)?.description;

export default class {
  checks = new Map();

  onTestEnd(test, result) {
    const id = note(test, 'id');
    const browser = test.parent.project().name;
    const known = note(result, 'known');
    const limit = note(result, 'limit');
    const run = {
      status: result.status !== 'passed' ? 'broken' : limit ? 'not testable' : known ? 'known break' : 'works',
      seconds: Math.round(result.duration / 100) / 10,
      ...(known && { known, error: note(result, 'error') }),
      ...(limit && { limit }),
      ...(note(result, 'note') && { note: note(result, 'note') }),
      ...(result.error && { error: String(result.error.message).replace(/\u001b\[[\d;]*m/g, '').slice(0, 1500) }),
    };
    const key = `${browser} ${id}`;
    if (!this.checks.has(key)) this.checks.set(key, { id, title: test.title, browser, runs: [] });
    this.checks.get(key).runs.push(run);
  }

  onEnd() {
    const file = process.env.CHECKS_RESULTS;
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify([...this.checks.values()], null, 1));
  }
}
