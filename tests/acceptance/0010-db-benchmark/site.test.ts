import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../../..', file), 'utf8');

describe('the site', () => {
  it('is built without the benchmark', () => {
    expect(read('vite.config.ts')).not.toMatch(/bench/);
    expect(read('package.json')).not.toMatch(/bench|playwright/);
    expect(read('tsconfig.json')).not.toMatch(/bench/);
    expect(read('src/sw.ts')).not.toMatch(/bench/);
  });

  it('has a benchmark that brings no packages and builds apart from it', () => {
    const own = JSON.parse(read('bench/package.json')) as Record<string, unknown>;
    expect(own.dependencies).toBeUndefined();
    expect(own.devDependencies).toBeUndefined();
    expect(read('bench/vite.config.ts')).toMatch(/outDir: join\(import\.meta\.dirname, 'dist'\)/);
    // Every Python package has one exact version.
    for (const line of read('bench/requirements.txt').trim().split('\n')) expect(line).toMatch(/^[a-z]+==[\d.]+$/);
  });
});
