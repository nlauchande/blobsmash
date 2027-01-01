// Acceptance tests for change 0013: the browser checks keep out of the way. Row 7 of spec.md.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const json = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'tests/browsers'], { cwd: ROOT, encoding: 'utf8' })
  .trim()
  .split('\n');

describe('tests/browsers', () => {
  it('holds nothing that Vitest or the type check would pick up', () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f))).toEqual([]);
    expect(files.filter((f) => /\.[cm]?tsx?$/.test(f))).toEqual([]);
  });

  it('pins its own dependencies and adds none to the site', () => {
    const own = json('tests/browsers/package.json').devDependencies as Record<string, string>;
    expect(own['@playwright/test']).toBe('1.63.0');
    for (const version of Object.values(own)) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    const site = json('package.json');
    const all = { ...site.dependencies, ...site.devDependencies };
    for (const name of Object.keys(own)) expect(all).not.toHaveProperty([name]);
  });

  it('commits no browser builds, generated data or other large files', () => {
    expect(files.filter((f) => /\/(\.data|\.out|\.browsers|node_modules)\//.test(f))).toEqual([]);
  });
});
