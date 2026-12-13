import { describe, expect, it } from 'vitest';
import { acceptFor, kindOf } from '../src/kinds';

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

  it('offers only the chosen kind in the file picker', () => {
    expect(acceptFor('csv').split(',')).toEqual(['text/csv', 'text/tab-separated-values', '.csv', '.tsv']);
    expect(acceptFor('pdf')).not.toContain('csv');
  });
});
