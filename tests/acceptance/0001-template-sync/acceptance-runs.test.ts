// Acceptance test for change 0001-template-sync. The sync copies template tooling, so the one
// test checks blobsmash's own config: the gate can see the acceptance tests, npm test skips them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

it('test_npm_test_skips_acceptance_gate_does_not', () => {
  const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
  const test = pkg.scripts?.test ?? '';
  expect(test, 'npm test should run vitest').toMatch(/\bvitest\b/);
  expect(test, 'npm test should exclude tests/acceptance').toMatch(/--exclude[ =]['"]?tests\/acceptance/);
  const code = read('vite.config.ts')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
  expect(code, 'vite.config.ts should not hide tests/acceptance from the gate').not.toContain('tests/acceptance');
});
