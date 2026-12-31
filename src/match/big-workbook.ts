/**
 * Writes an .xlsx a few rows at a time, for results too big for
 * src/table/xlsx.ts, which needs every cell in memory at once. Rows are
 * compressed as they come and text sits in the cells themselves (Excel's
 * "inline strings"), so nothing grows with the number of rows. Cells hold the
 * same values as the other writer gives; only the packaging differs.
 */
import { strToU8, unzipSync, Zip, ZipDeflate } from 'fflate';
import { columnName, escapeXml, rowsToSheet, writeWorkbook } from '../table/xlsx';

export class BigWorkbook {
  private readonly zip: Zip;
  private sheet?: ZipDeflate;
  private sheets = 0;
  private row = 0;
  private readonly refs: string[] = [];

  /** `out` gets the file's bytes in order, as they are ready. */
  constructor(names: string[], out: (bytes: Uint8Array) => void) {
    this.zip = new Zip((error, bytes) => {
      if (error) throw error;
      out(bytes);
    });
    // The parts around the sheets are those of an empty workbook with the same
    // sheet names. They go first, as some readers want.
    const parts = unzipSync(writeWorkbook(names.map((name) => rowsToSheet(name, []))), { filter: ({ name }) => !name.startsWith('xl/worksheets/') });
    for (const [path, bytes] of Object.entries(parts)) this.file(path).push(bytes, true);
  }

  /** Starts the next sheet, in the order of the names; the rows added next go into it. */
  nextSheet(): void {
    this.endSheet();
    this.row = 0;
    this.sheet = this.file(`xl/worksheets/sheet${++this.sheets}.xml`);
    this.sheet.push(
      strToU8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
      ),
    );
  }

  addRows(rows: string[][]): void {
    let xml = '';
    let current = -1;
    // rowsToSheet decides what is a number and what stays text, as for small workbooks.
    for (const cell of rowsToSheet('', rows).cells) {
      if (cell.row !== current) {
        if (current >= 0) xml += '</row>';
        current = cell.row;
        xml += `<row r="${this.row + current + 1}">`;
      }
      const ref = `${(this.refs[cell.col] ??= columnName(cell.col))}${this.row + current + 1}`;
      if (cell.type === 'n') xml += `<c r="${ref}"><v>${cell.value}</v></c>`;
      else {
        const text = String(cell.value);
        xml += `<c r="${ref}" t="inlineStr"><is><t${/^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : ''}>${escapeXml(text)}</t></is></c>`;
      }
    }
    if (current >= 0) xml += '</row>';
    this.row += rows.length;
    if (xml) this.sheet!.push(strToU8(xml));
  }

  finish(): void {
    this.endSheet();
    this.zip.end();
  }

  private endSheet(): void {
    this.sheet?.push(strToU8('</sheetData></worksheet>'), true);
    this.sheet = undefined;
  }

  private file(path: string): ZipDeflate {
    // Level 1: a million-row sheet is about a gigabyte of XML, and mostly repeats itself.
    const entry = new ZipDeflate(path, { level: 1 });
    this.zip.add(entry);
    return entry;
  }
}
