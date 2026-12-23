// Acceptance tests for change 0011: the page, and where things load. Row 17 of spec.md.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');

describe('learn page', () => {
  it('is built, precached, links home, takes the formats, and adds no dependency', () => {
    const page = read('learn.html');
    expect(read('vite.config.ts')).toMatch(/learn: join\(import\.meta\.dirname, 'learn\.html'\)/);
    expect(page).toMatch(/<a class="back" href="\.\/">← All tasks<\/a>/);
    expect(page).toMatch(/<h1>Predict a column\.<\/h1>/);
    expect(page).toMatch(/guess/i);
    expect(page).toMatch(/<script type="module" src="\/src\/learn\/main\.ts"><\/script>/);
    const accepts = [...page.matchAll(/<input[^>]*type="file"[^>]*accept="([^"]+)"/g)].map((m) => m[1]!.split(','));
    expect(accepts).toHaveLength(2);
    for (const accept of accepts) for (const ext of ['.csv', '.xlsx', '.parquet', '.json', '.jsonl']) expect(accept).toContain(ext);
    expect(Object.keys(JSON.parse(read('package.json')).dependencies).sort()).toEqual(['@cantoo/pdf-lib', '@duckdb/duckdb-wasm', 'fflate', 'pdfjs-dist']);

    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0011-'));
    try {
      for (const file of ['index.html', 'learn.html']) writeFileSync(join(dir, file), file);
      expect(precacheManifest(dir).files).toContain('./learn.html');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('trains in a worker: the page never imports the training code', () => {
    const main = read('src', 'learn', 'main.ts');
    expect(main).toMatch(/new Worker\(new URL\('\.\/worker\.ts', import\.meta\.url\)/);
    for (const file of ['main.ts', 'advise.ts', 'sql.ts', 'limits.ts']) {
      const values = [...read('src', 'learn', file).matchAll(/^import (?!type)[\s\S]*?from '([^']+)'/gm)].map((m) => m[1]);
      for (const heavy of ['./train', './trees', './linear', './encode']) expect(values, file).not.toContain(heavy);
    }
  });
});
