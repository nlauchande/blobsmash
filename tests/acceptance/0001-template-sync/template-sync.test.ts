// Acceptance tests for change 0001-template-sync: blobsmash's process tooling matches the
// template's main (the language setting), with blobsmash's own config adapted. One test per
// row of spec.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const exists = (path: string) => existsSync(join(ROOT, path));

it('test_language_is_typescript', () => {
  const out = execFileSync('python3', ['scripts/gate.py', 'language'], { cwd: ROOT, encoding: 'utf8' });
  expect(out.trim()).toBe('typescript');
});

it('test_acceptance_command_removed', () => {
  const settings = read('sdlc.toml')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .join('\n');
  expect(settings, 'sdlc.toml still sets acceptance_command').not.toMatch(/^\s*acceptance_command\s*=/m);
  expect(exists('vitest.acceptance.config.ts'), 'vitest.acceptance.config.ts should be gone').toBe(false);
});

it('test_npm_test_skips_acceptance_gate_does_not', () => {
  const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
  const test = pkg.scripts?.test ?? '';
  expect(test, 'npm test should run vitest').toMatch(/\bvitest\b/);
  expect(test, 'npm test should exclude tests/acceptance').toMatch(/--exclude[ =]['"]?tests\/acceptance/);
  expect(read('vite.config.ts'), 'vite.config.ts should not hide tests/acceptance from the gate').not.toContain(
    'tests/acceptance',
  );
});

it('test_ci_language_step_and_hardening', () => {
  const workflow = read('.github/workflows/sdlc-gates.yml');
  expect(workflow).toContain('gate.py language');
  const steps = workflow.split('\n      - ');
  const node = steps.filter((s) => s.includes('actions/setup-node'));
  const npm = steps.filter((s) => s.includes('npm ci'));
  expect(node.length, 'CI should set up Node').toBeGreaterThan(0);
  expect(npm.length, 'CI should run npm ci').toBeGreaterThan(0);
  for (const s of [...node, ...npm]) {
    expect(s, 'Node and npm ci should run only for TypeScript').toMatch(/if:.*typescript/);
  }
  expect(workflow).toMatch(/^permissions:\s*\n\s+contents:\s*read/m);
});

it('test_docs_describe_languages', () => {
  expect(read('REVIEW.md')).toContain('test-runner config');
  expect(read('AGENTS.md')).toContain('`language`');
  expect(read('docs/sdlc.md')).toContain('\n## Languages');
});

it('test_gate_tests_synced', () => {
  expect(exists('tests/sdlc/test_language_agnostic.py')).toBe(true);
  expect(exists('tests/sdlc/test_acceptance_command.py')).toBe(false);
});

it('test_codeowners_owns_vite_config', () => {
  const lines = read('.github/CODEOWNERS')
    .split('\n')
    .filter((l) => l.trim() && !l.trimStart().startsWith('#'));
  const owned = lines.map((l) => l.trim().split(/\s+/)).filter((p) => p.length > 1 && p[1]!.startsWith('@'));
  expect(owned.some((p) => p[0] === '/vite.config.ts'), 'Give /vite.config.ts an owner').toBe(true);
  expect(lines.join('\n')).not.toContain('vitest.acceptance.config.ts');
});

it('test_csp_unchanged', () => {
  expect(read('vite.config.ts')).toContain("connect-src 'self'");
});
