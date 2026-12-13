import { describe, expect, it } from 'vitest';
import { formatBytes, plural, toFilename, toPdfFilename } from '../src/format';

describe('toPdfFilename', () => {
  it.each([
    ['merged', 'merged.pdf'],
    ['report.pdf', 'report.pdf'],
    ['Report.PDF', 'Report.pdf'],
    ['', 'merged.pdf'],
    ['   ', 'merged.pdf'],
    ['../../etc/passwd', 'etcpasswd.pdf'],
    ['a<b>:c|d?e*f', 'abcdef.pdf'],
    ['  spaced out  ', 'spaced out.pdf'],
    ['v1.2 final', 'v1.2 final.pdf'],
  ])('%j → %j', (input, expected) => {
    expect(toPdfFilename(input)).toBe(expected);
  });
});

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [1536, '1.5 KB'],
    [10 * 1024, '10 KB'],
    [5 * 1024 * 1024, '5.0 MB'],
    [3 * 1024 ** 3, '3.0 GB'],
  ])('%d → %s', (input, expected) => {
    expect(formatBytes(input)).toBe(expected);
  });
});

describe('plural', () => {
  it('picks the right form', () => {
    expect(plural(1, 'page')).toBe('1 page');
    expect(plural(2, 'page')).toBe('2 pages');
    expect(plural(0, 'file')).toBe('0 files');
  });
});

describe('toFilename', () => {
  it.each([
    ['merged', 'csv', 'merged.csv'],
    ['report.csv', 'csv', 'report.csv'],
    ['report.xlsx', 'xlsx', 'report.xlsx'],
    ['report.pdf', 'xlsx', 'report.xlsx'],
    ['', 'tsv', 'merged.tsv'],
  ])('%j as %s → %j', (input, extension, expected) => {
    expect(toFilename(input, extension)).toBe(expected);
  });
});
