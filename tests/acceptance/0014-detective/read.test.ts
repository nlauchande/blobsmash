// Acceptance tests for change 0014: reading files as plain text, and what is done with files that aren't tables.
import { vi, describe, expect, it } from 'vitest';
import { describeOther, isSystemFile, trimRoot } from '../../../src/detective/files';
import { isProse, columnNames, eachRow, layoutOf, readTable, ReadError, toText } from '../../../src/detective/read';
import { parseCsv } from '../../../src/table/csv';
import { openBench } from './node';

// Starting DuckDB takes a few seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe('text files', () => {
  it('tells a letter from a table', () => {
    expect(isProse(readTable('Hello, here are the files you asked for\nThe orders are in the workbook\nRegards\n'))).toBe(true);
    expect(isProse(readTable('name,amount\nAna,3\nZola,4\n'))).toBe(false);
  });
});

describe('reading', () => {
  it('keeps every cell exactly as written, whatever is in it', async () => {
    const odd = ['00123', ' 1e5 ', '03/04/2025', 'a,b;c\td|e', 'say "hi"', "it's # \\ 5", 'two\nlines', '\u00a0x', 'true', 'NULL', 'v', 'žluťoučký 東京'];
    const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const bench = await openBench();
    const f = await bench.add('odd.csv', `n,value\n${odd.map((v, i) => `${i},${quote(v)}`).join('\n')}\n`);
    const rows = await bench.sql(`SELECT c1 FROM f${f.n}_raw ORDER BY r`);
    expect(rows.map((r) => r.c1)).toEqual(odd);
    bench.close();
  });

  it('splits rows the same way as the CSV reader the other tools use', () => {
    const text = 'a,"b ""q"", c",d\r\n1,,"x\ny"\n,,\n"open, end';
    const rows: string[][] = [];
    eachRow(text, ',', (r) => void rows.push(r));
    expect(rows).toEqual(parseCsv(text, ','));
  });

  it('finds the header under a report title, and the separator', () => {
    const text = 'Sales report, June\nPrinted 1/7/2025\n\nid;name;total\n1;Ana;5,00\n2;Bo;6,00\n3;Cy;7,50\n';
    const read = readTable(text);
    expect(read).toMatchObject({ delimiter: ';', names: ['id', 'name', 'total'], rows: 3, blankLines: 1 });
    expect(read.preamble).toEqual(['Sales report, June', 'Printed 1/7/2025']);
    // Switched off, the first line is the header again and nothing is skipped.
    expect(readTable(text, true).preamble).toEqual([]);
    expect(readTable(text, true).rows).toBe(5);
  });

  it('names columns when there is no header, and tells repeated names apart', () => {
    expect(layoutOf('1,ana@x.com,5\n2,bo@x.com,6\n').headerRow).toBe(-1);
    expect(readTable('1,ana@x.com,5\n2,bo@x.com,6\n')).toMatchObject({ rows: 2, names: ['Column 1', 'Column 2', 'Column 3'] });
    expect(layoutOf('region,2023,2024\nNorth,5,6\nSouth,7,8\n').headerRow).toBe(0);
    expect(columnNames([' Name', 'name', ''], 4)).toEqual(['Name', 'name (2)', 'Column 3', 'Column 4']);
  });

  it('keeps cells beyond the header and says so', () => {
    expect(readTable('a,b\n1,2,3\n4\n')).toMatchObject({ names: ['a', 'b', 'Column 3'], longRows: 1, shortRows: 1 });
  });

  it('refuses binary and empty files with a plain reason', () => {
    expect(() => toText(new Uint8Array([80, 75, 0, 4]))).toThrow(ReadError);
    expect(() => readTable('')).toThrow('This file is empty.');
    expect(() => readTable('a,b\n')).toThrow('This file has a header but no rows.');
    expect(toText(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x2c, 0]))).toBe('a,');
  });

  it('names files it does not read, and skips the ones computers keep for themselves', () => {
    expect(describeOther('scan.PDF')).toMatch(/PDF/);
    expect(describeOther('old.xls')).toMatch(/Save it as \.xlsx/);
    expect(describeOther('thing.qqq')).toMatch(/Not a kind of file/);
    expect(['.DS_Store', 'a/Thumbs.db', 'a/~$book.xlsx', '__MACOSX/a.csv'].every(isSystemFile)).toBe(true);
    expect(isSystemFile('a/orders.csv')).toBe(false);
    expect(trimRoot([{ path: 'June/a.csv' }, { path: 'June/x/b.csv' }]).map((f) => f.path)).toEqual(['a.csv', 'x/b.csv']);
  });
});
