// Acceptance tests for change 0005: Excel sheets. Row 6 of spec.md.
import { describe, expect, it } from 'vitest';
import { listSheets, sheetToCsv } from '../../../src/filter/excel';
import { writeWorkbook, type Sheet } from '../../../src/table/xlsx';

const sheet = (name: string, cells: Sheet['cells']): Sheet => ({ name, cells, merges: [], widths: [] });

const book = writeWorkbook([
  sheet('Summary', [{ row: 0, col: 0, type: 's', value: 'total' }]),
  sheet('Orders', [
    { row: 0, col: 0, type: 's', value: 'id' },
    { row: 0, col: 1, type: 's', value: 'day' },
    { row: 1, col: 0, type: 'n', value: 1 },
    // 46023 is 2026-01-01 in Excel's day count.
    { row: 1, col: 1, type: 'n', value: 46023, date: true },
  ]),
]);

describe('sheets', () => {
  it('lists every sheet with data, and converts the one picked', () => {
    expect(listSheets(book)).toEqual([
      { index: 0, name: 'Summary', rows: 1 },
      { index: 1, name: 'Orders', rows: 2 },
    ]);
    expect(sheetToCsv(book, 1)).toBe('id,day\r\n1,2026-01-01\r\n');
  });
});
