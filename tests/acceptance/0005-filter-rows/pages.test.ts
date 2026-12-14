// Acceptance tests for change 0005: pages, navigation, lazy engine, CSP. Rows 7 to 10 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');
const home = read('index.html');
const filter = read('filter.html');
const vite = read('vite.config.ts');

describe('filter page', () => {
  it('is a Vite input that loads src/filter/main.ts and accepts the four formats', () => {
    expect(vite).toMatch(/filter\.html/);
    expect(filter).toMatch(/<script type="module" src="\/src\/filter\/main\.ts"><\/script>/);
    const accept = /<input[^>]*type="file"[^>]*accept="([^"]+)"/.exec(filter)?.[1] ?? '';
    for (const ext of ['.csv', '.tsv', '.txt', '.xlsx', '.xlsm', '.parquet', '.pq', '.json', '.jsonl', '.ndjson']) {
      expect(accept.split(',')).toContain(ext);
    }
  });
});

// Change 0006 (edit approved by Natu, 2026-12-14): the tool cards became a task list on the
// home page and a back link on each tool page.
describe('back links', () => {
  it('the home page links to both tools, and each tool page links back home', () => {
    const tasks = /<nav class="tasks" aria-label="Tasks">([\s\S]*?)<\/nav>/.exec(home)?.[1] ?? '';
    expect(tasks).toMatch(/href="\.\/filter\.html"/);
    expect(tasks).toMatch(/href="\.\/combine\.html"/);
    for (const html of [filter, read('combine.html')]) {
      expect(html).toMatch(/<a class="back" href="\.\/">/);
    }
  });
});

describe('lazy engine', () => {
  it('never loads DuckDB on the home page, and only dynamically on Filter rows', () => {
    expect(read('src', 'main.ts')).not.toMatch(/duckdb|filter\//);
    const engine = read('src', 'filter', 'engine.ts');
    expect(engine).not.toMatch(/^import\s+(?!type)[^;]*@duckdb\/duckdb-wasm/m);
    expect(engine).toMatch(/import\(\s*['"]@duckdb\/duckdb-wasm['"]\s*\)/);
    expect(read('src', 'filter', 'main.ts')).not.toMatch(/^import\s+(?!type)[^;]*@duckdb/m);
  });
});

describe('CSP', () => {
  it('still only lets the page talk to its own origin', () => {
    expect(vite).toMatch(/"connect-src 'self'"/);
    expect(vite).not.toMatch(/duckdb\.org|https?:\/\/(?!github)/);
  });
});
