/**
 * A file's bytes as a grid of cells, with blobsmash's own CSV and Excel readers.
 * Line r of the grid is row r + 1 of the file, blank rows included, so a row
 * number in the film can be found again in a spreadsheet.
 */
import { listSheets, sheetToCsv, type SheetInfo } from '../filter/excel';
import { decodeText, looksBinary, parseCsv } from '../table/csv';
import type { Grid } from './model';

export type ReadProblem = 'empty' | 'not-csv';
export interface ReadResult {
  grid: Grid;
  sheets?: SheetInfo[];
  sheet?: number;
}

export const isExcel = (name: string) => /\.(xlsx|xlsm)$/i.test(name);
export const isReadable = (name: string) => isExcel(name) || /\.(csv|tsv|txt)$/i.test(name);

/** Throws the Excel reader's own ExcelError for a workbook it can't open. */
export function readGrid(name: string, bytes: Uint8Array, sheet?: number): ReadResult | ReadProblem {
  if (bytes.length === 0) return 'empty';
  if (isExcel(name)) {
    const sheets = listSheets(bytes);
    if (sheets.length === 0) return 'empty';
    // The sheet with the most rows is most likely the data; the others are often notes.
    const chosen = sheets.find((s) => s.index === sheet) ?? sheets.reduce((a, b) => (b.rows > a.rows ? b : a));
    return { grid: parseCsv(sheetToCsv(bytes, chosen.index), ','), sheets, sheet: chosen.index };
  }
  if (looksBinary(bytes)) return 'not-csv';
  const text = decodeText(bytes);
  const grid = parseCsv(text, delimiterOf(text));
  return grid.some((row) => row.some((cell) => cell.trim() !== '')) ? { grid } : 'empty';
}

/**
 * The separator that cuts the most lines into the same number of cells. The
 * shared detector looks at the first line only, which a title line can fool.
 */
function delimiterOf(text: string) {
  const lines = text.split(/\r?\n/, 40).filter((line) => line.trim() !== '');
  let best = { delimiter: ',' as ',' | ';' | '\t' | '|', score: 0 };
  for (const delimiter of [',', ';', '\t', '|'] as const) {
    const counts = parseCsv(lines.join('\n'), delimiter).map((row) => row.length);
    const usual = [...counts].sort((a, b) => a - b)[counts.length >> 1] ?? 1;
    const score = usual > 1 ? (counts.filter((c) => c === usual).length / counts.length) * Math.min(usual, 4) : 0;
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}
