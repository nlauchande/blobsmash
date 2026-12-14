/**
 * Excel for Filter rows: list a workbook's sheets and turn one into CSV text
 * that DuckDB can read. Uses blobsmash's own reader (src/table/xlsx.ts), not
 * DuckDB's excel extension. DOM-free, so it runs in a worker.
 */
import { toCsv } from '../table/csv';
import { readWorkbook, rowsUsed, type Cell, type ExcelProblem, type Sheet } from '../table/xlsx';

export interface SheetInfo {
  /** Position in the workbook, counting from 0. */
  index: number;
  name: string;
  rows: number;
}

const DAY = 86_400_000;
// Excel counts days from 1899-12-30 (the 1900 leap-year bug folded in).
const EPOCH = Date.UTC(1899, 11, 30);

function text(cell: Cell): string {
  if (cell.type === 'n' && cell.date) {
    const iso = new Date(EPOCH + Math.round(cell.value * DAY)).toISOString();
    return cell.value % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
  }
  if (cell.type === 'b') return cell.value ? 'true' : 'false';
  return String(cell.value);
}

function book(bytes: Uint8Array): Sheet[] {
  const sheets = readWorkbook(bytes);
  if (typeof sheets === 'string') throw new ExcelError(sheets);
  return sheets;
}

export class ExcelError extends Error {
  constructor(readonly problem: ExcelProblem) {
    super(problem);
  }
}

/** Every sheet that holds data, in workbook order. */
export function listSheets(bytes: Uint8Array): SheetInfo[] {
  return book(bytes)
    .map((sheet, index) => ({ index, name: sheet.name, rows: rowsUsed(sheet) }))
    .filter((s) => s.rows > 0);
}

/** One sheet as CSV text; its first row is the header. */
export function sheetToCsv(bytes: Uint8Array, index: number): string {
  const sheet = book(bytes)[index];
  if (!sheet) throw new ExcelError('empty');
  const width = sheet.cells.reduce((max, c) => Math.max(max, c.col + 1), 0);
  const rows = Array.from({ length: rowsUsed(sheet) }, () => new Array<string>(width).fill(''));
  for (const cell of sheet.cells) rows[cell.row]![cell.col] = text(cell);
  return toCsv(rows);
}
