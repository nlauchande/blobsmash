// Acceptance tests for change 0000: blobsmash adopts the AI-native SDLC with a human owner.
// Ported from the template's pytest version (test_repo_init.py), one test per row of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const MARKER = 'Add your own architecture, style and domain rules below this line.';
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

it('test_intent_names_owner', () => {
  const intent = read('changes/0000-repo-init/intent.md');
  expect(intent, "Write your GitHub handle after 'Owner (human): @' in intent.md").toMatch(
    /^\**Owner \(human\):\**\s*@[A-Za-z0-9]/m,
  );
});

it('test_codeowners_filled', () => {
  const text = read('.github/CODEOWNERS');
  expect(text, 'Replace @YOUR-HANDLE in .github/CODEOWNERS').not.toContain('@YOUR-HANDLE');
  const owned = new Set(
    text
      .split('\n')
      .filter((l) => l.trim() && !l.trimStart().startsWith('#'))
      .map((l) => l.trim().split(/\s+/))
      .filter((parts) => parts.length > 1 && parts[1]!.startsWith('@'))
      .map((parts) => parts[0]),
  );
  for (const path of ['/AGENTS.md', '/tests/acceptance/', '/scripts/gate.py']) {
    expect(owned.has(path), `Give ${path} an owner in .github/CODEOWNERS (remove the '#')`).toBe(true);
  }
});

it('test_agents_has_project_rules', () => {
  const text = read('AGENTS.md');
  expect(text, 'Keep the marker line in AGENTS.md').toContain(MARKER);
  const below = text.split(MARKER)[1]!;
  expect(
    below.split('\n').some((l) => l.trim() && !l.trim().startsWith('<!--')),
    'Add at least one project rule below the marker line in AGENTS.md',
  ).toBe(true);
});
