// Acceptance tests for change 0005: pages, navigation, lazy engine, CSP. Rows 7 to 10 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');
const home = read('index.html');
const filter = read('filter.html');
const vite = read('vite.config.ts');

const nav = (html: string) => /<nav class="tools" aria-label="Tools">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
const link = (html: string, href: string) => new RegExp(`<a[^>]*href="${href.replace('.', '\\.')}"[^>]*>`).exec(nav(html))?.[0] ?? '';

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

describe('tool cards', () => {
  it('shows both tools on both pages, marking the current one', () => {
    for (const html of [home, filter]) {
      expect(link(html, './')).not.toBe('');
      expect(link(html, './filter.html')).not.toBe('');
      expect(nav(html)).toMatch(/Combine files/);
      expect(nav(html)).toMatch(/Filter rows/);
    }
    expect(link(home, './')).toMatch(/aria-current="page"/);
    expect(link(home, './filter.html')).not.toMatch(/aria-current/);
    expect(link(filter, './filter.html')).toMatch(/aria-current="page"/);
    expect(link(filter, './')).not.toMatch(/aria-current/);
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
