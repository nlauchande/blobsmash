// Acceptance tests for change 0002: Files into one PDF. Rows 1 to 5 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { acceptFor, combineLabel, KIND_NAMES, kindOf } from '../../../src/kinds';

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('files of the Files kind', () => {
  it.each([
    [{ name: 'Scan 1.jpg', type: '' }],
    [{ name: 'Scan 1.JPEG', type: '' }],
    [{ name: 'photo.png', type: '' }],
    [{ name: 'IMG_0001.HEIC', type: '' }],
    [{ name: 'IMG_0002.heif', type: '' }],
    [{ name: 'download', type: 'image/jpeg' }],
    [{ name: 'download', type: 'image/png' }],
    [{ name: 'download', type: 'image/heic' }],
    [{ name: 'passport.pdf', type: '' }],
  ])('%j is in the Files kind', (file) => {
    expect(kindOf(file)).toBe('pdf');
  });
});

it('picker offers PDFs and images', () => {
  const offered = acceptFor('pdf').split(',');
  for (const entry of ['.pdf', '.jpg', '.jpeg', '.png', '.heic', '.heif', 'image/jpeg', 'image/png']) {
    expect(offered).toContain(entry);
  }
  expect(offered).not.toContain('.csv');
});

it('other images are turned away', () => {
  expect(kindOf({ name: 'anim.gif', type: 'image/gif' })).toBeUndefined();
  expect(kindOf({ name: 'pic.webp', type: 'image/webp' })).toBeUndefined();
});

it('wording', () => {
  expect(KIND_NAMES.pdf).toBe('files');
  expect(combineLabel('pdf', 3)).toBe('Combine 3 files & download');
  expect(combineLabel('csv', 2)).toBe('Combine 2 CSVs & download');
  expect(combineLabel('excel', 4)).toBe('Combine 4 workbooks & download');
});

it('the first tile', () => {
  // Combine moved to combine.html in change 0006 (edit approved by Natu, 2026-12-14).
  const html = readFileSync(join(ROOT, 'combine.html'), 'utf8');
  const tile = /<label data-kind="pdf">(.*?)<\/label>/s.exec(html)?.[1] ?? '';
  expect(tile).toContain('value="pdf"');
  expect(tile).toMatch(/<span>\s*Files\s*<small>into one PDF<\/small>\s*<\/span>/);
});
