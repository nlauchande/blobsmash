// Acceptance tests for change 0005: add-ons, service worker, pinned engine. Rows 11 to 13 of spec.md.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DUCKDB_VERSION, EXTENSIONS } from '../../../src/filter/extensions';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('add-ons', () => {
  it('commits the Parquet and JSON add-ons, matching their pinned hashes', () => {
    expect(Object.keys(EXTENSIONS).sort()).toEqual(['json', 'parquet']);
    for (const [name, sha256] of Object.entries(EXTENSIONS)) {
      const path = join(ROOT, 'public', 'duckdb-ext', DUCKDB_VERSION, 'wasm_eh', `${name}.duckdb_extension.wasm`);
      const bytes = readFileSync(path);
      expect([...bytes.subarray(0, 4)]).toEqual([0x00, 0x61, 0x73, 0x6d]); // \0asm
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
    }
  });
});

describe('service worker', () => {
  it('precaches filter.html but not the DuckDB wasm files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0005-'));
    try {
      for (const file of [
        'index.html',
        'filter.html',
        'assets/filter-abc.js',
        'assets/duckdb-eh-abc.wasm',
        `duckdb-ext/${DUCKDB_VERSION}/wasm_eh/parquet.duckdb_extension.wasm`,
      ]) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), file);
      }
      const { files } = precacheManifest(dir);
      expect(files).toContain('./filter.html');
      expect(files).toContain('./assets/filter-abc.js');
      expect(files.filter((f) => f.endsWith('.wasm'))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps .wasm on first fetch and serves cached pages as themselves', () => {
    const sw = readFileSync(join(ROOT, 'src', 'sw.ts'), 'utf8');
    expect(sw).toMatch(/\\\.wasm\$/);
    expect(sw).toMatch(/cache\.put\(/);
    expect(sw).toMatch(/cache\.match\(request/);
  });
});

describe('pinned', () => {
  it('pins @duckdb/duckdb-wasm to an exact version', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@duckdb/duckdb-wasm']).toMatch(/^\d+\.\d+\.\d+(-[\w.]+)?$/);
  });
});
