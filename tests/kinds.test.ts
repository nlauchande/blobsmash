import { describe, expect, it } from 'vitest';
import { familyOf, kindOf, sniffKind } from '../src/kinds';

describe('kindOf', () => {
  it.each([
    [{ name: 'a.PDF', type: '' }, 'pdf'],
    [{ name: 'a.csv', type: 'application/vnd.ms-excel' }, 'csv'],
    [{ name: 'a.tsv', type: '' }, 'csv'],
    [{ name: 'a.xlsx', type: '' }, 'excel'],
    [{ name: 'a.xls', type: '' }, 'excel'],
    [{ name: 'download', type: 'text/csv' }, 'csv'],
    [{ name: 'download', type: '' }, undefined],
  ])('%j → %s', (file, kind) => {
    expect(kindOf(file)).toBe(kind);
  });

  it('guesses from the first bytes when the name does not say', () => {
    expect(sniffKind(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe('excel');
    expect(sniffKind(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe('pdf');
  });

  it('groups CSVs with workbooks, apart from PDFs', () => {
    expect(familyOf('csv')).toBe(familyOf('excel'));
    expect(familyOf('pdf')).not.toBe(familyOf('csv'));
  });
});
