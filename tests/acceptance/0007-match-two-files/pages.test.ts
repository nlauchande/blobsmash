// Acceptance tests for change 0007: the page, the home row, and where DuckDB loads. Row 9 of spec.md.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');

describe('match page', () => {
  it('page: built, precached, linked from the home list, and DuckDB stays off other pages', () => {
    const page = read('match.html');
    expect(read('vite.config.ts')).toMatch(/match\.html/);
    expect(page).toMatch(/<a class="back" href="\.\/">← All tasks<\/a>/);
    expect(page).toMatch(/<h1>Match two files\.<\/h1>/);
    expect(page).toMatch(/<script type="module" src="\/src\/match\/main\.ts"><\/script>/);
    const accepts = [...page.matchAll(/<input[^>]*type="file"[^>]*accept="([^"]+)"/g)].map((m) => m[1]!.split(','));
    expect(accepts).toHaveLength(2);
    for (const accept of accepts) {
      for (const ext of ['.csv', '.tsv', '.txt', '.xlsx', '.xlsm', '.parquet', '.pq', '.json', '.jsonl', '.ndjson']) {
        expect(accept).toContain(ext);
      }
    }

    const nav = /<nav class="tasks" aria-label="Tasks">([\s\S]*?)<\/nav>/.exec(read('index.html'))?.[1] ?? '';
    const hrefs = [...nav.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    // Change 0011 adds learn.html (edit approved by Natu with 0011, 2027-01-01).
    // Change 0022 adds odd.html (edit approved by Natu with 0022, 2027-01-01).
    expect(hrefs).toEqual(['./filter.html', './match.html', './learn.html', './odd.html', './combine.html']);

    for (const entry of [['src', 'main.ts'], ['src', 'home.ts']]) expect(read(...entry)).not.toMatch(/duckdb|\.\/match\//);

    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0007-'));
    try {
      for (const file of ['index.html', 'match.html']) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), file);
      }
      expect(precacheManifest(dir).files).toContain('./match.html');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
