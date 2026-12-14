// Acceptance tests for change 0006: Combine's own page, back links, build and install. Rows 5 to 8 of spec.md.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');
const combine = read('combine.html');
const filter = read('filter.html');

describe('tool pages', () => {
  it('combine page: kind picker with the PDF tile first, drop zone, status, and src/main.ts', () => {
    const tile = /<label data-kind="pdf">(.*?)<\/label>/s.exec(combine)?.[1] ?? '';
    expect(tile).toMatch(/<span>\s*Files\s*<small>into one PDF<\/small>\s*<\/span>/);
    expect(combine.indexOf('data-kind="pdf"')).toBeLessThan(combine.indexOf('data-kind="csv"'));
    expect(combine).toMatch(/id="drop"/);
    expect(combine).toMatch(/id="status"/);
    expect(combine).toMatch(/<script type="module" src="\/src\/main\.ts"><\/script>/);
    expect(combine).toMatch(/<h1>Smash your files into one\.<\/h1>/);
  });

  it('back link: both tool pages link back to the list and have no tool cards', () => {
    for (const html of [combine, filter]) {
      expect(html).toMatch(/<a class="back" href="\.\/">← All tasks<\/a>/);
      expect(html).not.toMatch(/<nav class="tools"/);
    }
  });
});

describe('build, offline, install', () => {
  it('build and offline: combine.html is a Vite input and is precached', () => {
    expect(read('vite.config.ts')).toMatch(/combine\.html/);
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0006-'));
    try {
      for (const file of ['index.html', 'combine.html', 'filter.html']) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), file);
      }
      const { files } = precacheManifest(dir);
      expect(files).toContain('./combine.html');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('install: files opened with the app go to Combine; the app starts on the list', () => {
    const manifest = JSON.parse(read('public', 'manifest.webmanifest'));
    expect(manifest.file_handlers[0].action).toBe('./combine.html');
    expect(manifest.start_url).toBe('./');
  });
});
