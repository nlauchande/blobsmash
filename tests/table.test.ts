import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { inspectTable, mergeTables, TableSourceError, type TableSource } from '../src/table/core';
import { decodeText, detectDelimiter, parseCsv, readCsv, stackTables, toCsv } from '../src/table/csv';
import { columnName, isDateFormat, readWorkbook, sheetNamer, writeWorkbook, type Sheet } from '../src/table/xlsx';
import { fixture, text } from './helpers';

const csv = (name: string, body: string): TableSource => ({ kind: 'csv', name, read: () => Promise.resolve(text(body)) });
const excel = (name: string, bytes: Uint8Array): TableSource => ({ kind: 'excel', name, read: () => Promise.resolve(bytes) });
const book = (bytes: Uint8Array) => {
  const sheets = readWorkbook(bytes);
  if (typeof sheets === 'string') throw new Error(sheets);
  return sheets;
};
const value = (sheet: Sheet, ref: string) =>
  sheet.cells.find((cell) => `${columnName(cell.col)}${cell.row + 1}` === ref);

describe('parseCsv', () => {
  it('handles quotes, escaped quotes and line breaks inside fields', () => {
    expect(parseCsv('a,"b,c","say ""hi"""\r\n1,"two\nlines",3\n')).toEqual([
      ['a', 'b,c', 'say "hi"'],
      ['1', 'two\nlines', '3'],
    ]);
  });

  it('keeps a last line without a line break and empty fields', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
  });

  it.each([
    ['a,b\n1,2', ','],
    ['a;b;c\n1,5;2;3', ';'],
    ['a\tb\n1\t2', '\t'],
    ['"x;y",b,c\n', ','],
  ])('detects the delimiter of %j', (input, delimiter) => {
    expect(detectDelimiter(input)).toBe(delimiter);
  });

  it('round-trips through toCsv', () => {
    const rows = [
      ['name', 'note'],
      ['Ana', 'likes "quotes", commas\nand lines'],
      [' padded ', ''],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
    expect(parseCsv(toCsv(rows, ';'), ';')).toEqual(rows);
  });
});

describe('decodeText', () => {
  it('drops a byte order mark', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe('a');
  });

  it('falls back to Windows-1252 for text that is not UTF-8', () => {
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
  });
});

describe('readCsv', () => {
  it('flags empty and binary files', () => {
    expect(readCsv(new Uint8Array())).toBe('empty');
    expect(readCsv(text('\n\n'))).toBe('empty');
    expect(readCsv(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toBe('not-csv');
  });
});

describe('stackTables', () => {
  it('keeps one header when every file has the same one', () => {
    const result = stackTables([
      [['id', 'name'], ['1', 'a']],
      [[' id', 'name '], ['2', 'b'], ['3', 'c']],
    ]);
    expect(result).toEqual({
      rows: [['id', 'name'], ['1', 'a'], ['2', 'b'], ['3', 'c']],
      alignedByName: false,
    });
  });

  it('lines up columns by name when headers differ', () => {
    const result = stackTables([
      [['id', 'name'], ['1', 'a']],
      [['name', 'email', 'id'], ['b', 'b@x', '2']],
    ]);
    expect(result).toEqual({
      rows: [['id', 'name', 'email'], ['1', 'a', ''], ['2', 'b', 'b@x']],
      alignedByName: true,
    });
  });

  it('keeps repeated column names apart and extra cells at the end', () => {
    const result = stackTables([
      [['note', 'note'], ['a', 'b']],
      [['x', 'note'], ['1', 'c', 'spill']],
    ]);
    expect(result.rows).toEqual([
      ['note', 'note', 'x'],
      ['a', 'b', ''],
      ['c', '', '1', 'spill'],
    ]);
  });
});

describe('readWorkbook', () => {
  it('reads values, dates, merges and widths from an Excel-format file', () => {
    const [sales, notes] = book(fixture('sales.xlsx'));
    expect(sales!.name).toBe('Sales');
    expect(value(sales!, 'A1')).toMatchObject({ type: 's', value: 'Region' });
    expect(value(sales!, 'A3')).toMatchObject({ type: 's', value: 'Süd & Co' });
    expect(value(sales!, 'A4')).toMatchObject({ type: 's', value: '<East>' });
    expect(value(sales!, 'C2')).toMatchObject({ type: 'n', value: 2.5 });
    expect(value(sales!, 'C4')).toMatchObject({ type: 'b', value: true });
    // A formula keeps its last result.
    expect(value(sales!, 'D3')).toMatchObject({ type: 'n', value: 5 });
    expect(value(sales!, 'E2')).toMatchObject({ type: 'n', value: 46037, date: true });
    expect(value(sales!, 'E3')).toMatchObject({ type: 'n', date: true });
    expect(value(sales!, 'B4')).toBeUndefined();
    expect(sales!.merges).toEqual(['A6:C6']);
    expect(sales!.widths).toEqual([[1, 1, 24]]);

    expect(notes!.name).toBe('Notes');
    expect(value(notes!, 'A1')).toMatchObject({ value: '  padded  ' });
    expect(value(notes!, 'B2')).toMatchObject({ value: 0.5, date: true });
  });

  it('reads inline strings, namespace prefixes and cells without references', () => {
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const bytes = zipSync({
      '_rels/.rels': strToU8(`<Relationships><Relationship Id="r1" Type="${rel}/officeDocument" Target="/xl/workbook.xml"/></Relationships>`),
      'xl/workbook.xml': strToU8(`<x:workbook xmlns:x="${ns}" xmlns:rel="${rel}"><x:sheets><x:sheet name="Data" sheetId="1" rel:id="s1"/></x:sheets></x:workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<Relationships><Relationship Id="s1" Type="${rel}/worksheet" Target="sheets/one.xml"/></Relationships>`),
      'xl/sheets/one.xml': strToU8(
        `<x:worksheet xmlns:x="${ns}"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>hi &amp; bye</x:t></x:is></x:c><x:c><x:v>7</x:v></x:c></x:row><x:row r="3"><x:c t="str"><x:v>calc</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
      ),
    });
    const [sheet] = book(bytes);
    expect(sheet!.cells).toEqual([
      { row: 0, col: 0, type: 's', value: 'hi & bye' },
      { row: 0, col: 1, type: 'n', value: 7 },
      { row: 2, col: 0, type: 's', value: 'calc' },
    ]);
  });

  it('says why a file cannot be read', () => {
    expect(readWorkbook(new Uint8Array())).toBe('empty');
    expect(readWorkbook(text('a,b,c'))).toBe('not-excel');
    expect(readWorkbook(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9]))).toBe('not-excel');
    expect(readWorkbook(zipSync({ 'hello.txt': strToU8('hi') }))).toBe('not-excel');
    // Old .xls files and password-protected workbooks are OLE containers.
    expect(readWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe('unsupported-excel');
  });
});

describe('isDateFormat', () => {
  it.each([
    ['yyyy-mm-dd', true],
    ['[$-409]mmmm d, yyyy;@', true],
    ['[h]:mm:ss', true],
    ['0.00', false],
    ['"Days: "0', false],
    ['[Red]#,##0', false],
    ['General', false],
  ])('%s → %s', (code, expected) => {
    expect(isDateFormat(code)).toBe(expected);
  });
});

describe('sheetNamer', () => {
  it('follows Excel naming rules', () => {
    const name = sheetNamer();
    expect(name('Sales')).toBe('Sales');
    expect(name('sales')).toBe('sales (2)');
    expect(name('a/b:c*d?[e]')).toBe('a b c d e');
    expect(name('x'.repeat(40))).toBe('x'.repeat(31));
    expect(name('x'.repeat(40))).toBe(`${'x'.repeat(27)} (2)`);
    expect(name("''")).toBe('Sheet');
    expect(name('History')).toBe('History (2)');
  });
});

describe('writeWorkbook', () => {
  it('writes a workbook that reads back the same', () => {
    const [sales, notes] = book(fixture('sales.xlsx'));
    const again = book(writeWorkbook([sales!, { ...notes!, hidden: true }]));
    expect(again.map((sheet) => sheet.name)).toEqual(['Sales', 'Notes']);
    expect(again[0]!.cells).toEqual(sales!.cells);
    expect(again[0]!.merges).toEqual(sales!.merges);
    expect(again[0]!.widths).toEqual(sales!.widths);
    expect(again[1]!.cells).toEqual(notes!.cells);
    expect(again[1]!.hidden).toBe(true);
  });

  it('writes XML that escapes text and drops characters XML cannot hold', () => {
    const bytes = writeWorkbook([
      { name: 'A & B', cells: [{ row: 0, col: 0, type: 's', value: '<x>\u0001 & "y"' }], merges: [], widths: [] },
    ]);
    const files = unzipSync(bytes);
    expect(Object.keys(files)[0]).toBe('[Content_Types].xml');
    expect(strFromU8(files['xl/workbook.xml']!)).toContain('name="A &amp; B"');
    expect(strFromU8(files['xl/sharedStrings.xml']!)).toContain('&lt;x&gt; &amp; &quot;y&quot;');
    expect(book(bytes)[0]!.cells[0]).toMatchObject({ value: '<x> & "y"' });
  });
});

describe('inspectTable', () => {
  it('counts rows and columns of a CSV, not counting the header', () => {
    expect(inspectTable('csv', text('a,b,c\n1,2,3\n4,5,6\n'))).toEqual({ ok: true, rows: 2, columns: 3 });
  });

  it('counts sheets and rows of a workbook', () => {
    expect(inspectTable('excel', fixture('sales.xlsx'))).toEqual({ ok: true, sheets: 2, rows: 8 });
  });

  it('flags what it cannot read', () => {
    expect(inspectTable('csv', new Uint8Array())).toEqual({ ok: false, reason: 'empty' });
    expect(inspectTable('excel', text('nope'))).toEqual({ ok: false, reason: 'not-excel' });
  });
});

describe('mergeTables', () => {
  it('stacks CSVs under one header, keeping the first file’s delimiter', async () => {
    const progress: number[] = [];
    const result = await mergeTables(
      [csv('a.csv', 'id;name\n1;Ana\n'), csv('b.csv', 'id,name\n2,"Bo, Jr"\n')],
      ({ done }) => progress.push(done),
    );
    expect(result.format).toBe('csv');
    expect(result.rows).toBe(2);
    expect(new TextDecoder().decode(result.bytes)).toBe('id;name\r\n1;Ana\r\n2;Bo, Jr\r\n');
    expect(progress).toEqual([1, 2]);
  });

  it('puts every workbook sheet and every CSV into one workbook', async () => {
    const result = await mergeTables([
      excel('Q1 sales.xlsx', fixture('sales.xlsx')),
      csv('extra.csv', 'code,amount\n007,12.5\n1234567890123456789,x\n'),
      excel('sales.xlsx', fixture('sales.xlsx')),
    ]);
    expect(result.format).toBe('xlsx');
    const sheets = book(result.bytes);
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      'Q1 sales Sales',
      'Q1 sales Notes',
      'extra',
      'sales Sales',
      'sales Notes',
    ]);
    const extra = sheets[2]!;
    // Numbers become numbers; leading zeros and long IDs stay text.
    expect(value(extra, 'A2')).toMatchObject({ type: 's', value: '007' });
    expect(value(extra, 'B2')).toMatchObject({ type: 'n', value: 12.5 });
    expect(value(extra, 'A3')).toMatchObject({ type: 's', value: '1234567890123456789' });
    expect(value(sheets[0]!, 'E2')).toMatchObject({ value: 46037, date: true });
  });

  it('names the culprit when a file cannot be read', async () => {
    const attempt = mergeTables([csv('a.csv', 'a\n1'), excel('b.xlsx', text('not a workbook'))]);
    await expect(attempt).rejects.toBeInstanceOf(TableSourceError);
    await expect(attempt).rejects.toMatchObject({ index: 1, problem: { reason: 'not-excel' } });
  });
});
