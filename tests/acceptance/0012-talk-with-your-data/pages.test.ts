// Acceptance tests for change 0012: the page, what is loaded when, offline and weights. Rows 9 to 12 of spec.md.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODELS, PART_BYTES } from '../../../src/ask/models';
import { CACHE } from '../../../src/ask/store';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');

describe('page', () => {
  it('is built, links back, and loads its script', () => {
    const page = read('ask.html');
    expect(read('vite.config.ts')).toMatch(/ask\.html/);
    expect(page).toMatch(/<a class="back" href="\.\/">← All tasks<\/a>/);
    expect(page).toMatch(/<script type="module" src="\/src\/ask\/main\.ts"><\/script>/);
  });

  it('loads the model runtime only on demand, and never its copy on a CDN', () => {
    const llm = read('src', 'ask', 'llm.ts');
    expect(llm).not.toMatch(/^import\s+(?!type)[^;]*'@wllama\/wllama'/m);
    expect(llm).toMatch(/setCompat\(null\)/);
    expect(read('src', 'ask', 'main.ts')).not.toMatch(/^import\s+(?!type)[^;]*(@wllama|\.\/llm)'/m);
    expect(JSON.parse(read('package.json')).dependencies['@wllama/wllama']).toMatch(/^\d+\.\d+\.\d+$/);
    expect(read('vite.config.ts')).toMatch(/"connect-src 'self'"/);
  });
});

describe('weights', () => {
  it('are pinned, open, in parts a static host takes, and never committed', () => {
    expect(PART_BYTES).toBeLessThan(100_000_000);
    for (const m of MODELS) {
      expect(m.licence).toBe('Apache-2.0');
      expect(m.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(m.sha256).toHaveLength(Math.ceil(m.bytes / PART_BYTES));
      for (const hash of m.sha256) expect(hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(read('.gitignore')).toMatch(/^public\/models\/$/m);
  });

  it('and the runtime’s wasm are never downloaded with the site', () => {
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0012-'));
    try {
      for (const file of ['index.html', 'ask.html', 'assets/wllama-abc.wasm', 'models/x/part-00.bin', 'models/x/model.json']) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), file);
      }
      expect(precacheManifest(dir).files).toEqual(['./ask.html', './']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('are kept in a cache that a new version of the site does not clear', () => {
    const prefix = /const PREFIX = '([^']+)'/.exec(read('src', 'sw.ts'))![1]!;
    expect(CACHE.startsWith(prefix)).toBe(false);
  });
});
