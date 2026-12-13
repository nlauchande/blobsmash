import { readCsv, stackTables, toCsv, type Delimiter } from './csv';
import { readWorkbook, rowsToSheet, rowsUsed, sheetNamer, writeWorkbook, type Sheet } from './xlsx';

export type TableKind = 'csv' | 'excel';

/**
 * Why a spreadsheet can't be combined as-is.
 *
 * - `empty`: zero bytes, or no values at all.
 * - `not-csv`: binary data, so not a text file.
 * - `not-excel`: not an .xlsx workbook (or a broken one).
 * - `unsupported-excel`: an old binary .xls file or a password-protected
 *   workbook, which this page can't open.
 * - `too-many-rows`: a CSV with more rows than one Excel sheet can hold.
 */
export type TableProblem = {
  reason: 'empty' | 'not-csv' | 'not-excel' | 'unsupported-excel' | 'too-many-rows';
};

export type TableInspectResult =
  | { ok: true; rows: number; columns?: number; sheets?: number }
  | ({ ok: false } & TableProblem);

export interface TableSource {
  kind: TableKind;
  /** The file's name, used to name its sheets in a combined workbook. */
  name: string;
  read: () => Promise<Uint8Array>;
}

export interface TableMergeResult {
  bytes: Uint8Array;
  format: 'csv' | 'xlsx';
  /** Data rows (not counting a CSV's header row). */
  rows: number;
  sheets: number;
  /** CSV headers differed between files, so columns were matched by name. */
  alignedByName: boolean;
  delimiter: Delimiter;
}

export interface TableProgress {
  done: number;
  total: number;
}

export class TableSourceError extends Error {
  constructor(
    readonly index: number,
    readonly problem: TableProblem,
  ) {
    super(`Source ${index} can't be combined: ${problem.reason}`);
  }
}

// The most rows one Excel sheet can hold.
const EXCEL_MAX_ROWS = 1_048_576;

export function inspectTable(kind: TableKind, bytes: Uint8Array): TableInspectResult {
  if (kind === 'csv') {
    const table = readCsv(bytes);
    if (typeof table === 'string') return { ok: false, reason: table };
    const columns = table.rows.reduce((max, row) => Math.max(max, row.length), 0);
    return { ok: true, rows: table.rows.length - 1, columns };
  }
  const sheets = readWorkbook(bytes);
  if (typeof sheets === 'string') return { ok: false, reason: sheets };
  return { ok: true, sheets: sheets.length, rows: sheets.reduce((sum, sheet) => sum + rowsUsed(sheet), 0) };
}

const baseName = (name: string) => name.replace(/\.[^.]+$/, '') || name;

/**
 * Combines tables in order. CSVs alone become one CSV with a single header
 * row. If any workbook is among them the result is one workbook: every sheet
 * of every workbook, and each CSV as a sheet of its own.
 */
export async function mergeTables(
  sources: TableSource[],
  onProgress?: (progress: TableProgress) => void,
): Promise<TableMergeResult> {
  const total = sources.length;
  const toWorkbook = sources.some((source) => source.kind === 'excel');

  if (!toWorkbook) {
    const tables: string[][][] = [];
    let delimiter: Delimiter = ',';
    for (const [index, source] of sources.entries()) {
      const table = readCsv(await source.read());
      if (typeof table === 'string') throw new TableSourceError(index, { reason: table });
      if (index === 0) delimiter = table.delimiter;
      tables.push(table.rows);
      onProgress?.({ done: index + 1, total });
    }
    const { rows, alignedByName } = stackTables(tables);
    const bytes = new TextEncoder().encode(toCsv(rows, delimiter));
    return { bytes, format: 'csv', rows: Math.max(0, rows.length - 1), sheets: 1, alignedByName, delimiter };
  }

  const name = sheetNamer();
  const sheets: Sheet[] = [];
  for (const [index, source] of sources.entries()) {
    const bytes = await source.read();
    const base = baseName(source.name);
    if (source.kind === 'csv') {
      const table = readCsv(bytes);
      if (typeof table === 'string') throw new TableSourceError(index, { reason: table });
      if (table.rows.length > EXCEL_MAX_ROWS) throw new TableSourceError(index, { reason: 'too-many-rows' });
      sheets.push(rowsToSheet(name(base), table.rows));
    } else {
      const book = readWorkbook(bytes);
      if (typeof book === 'string') throw new TableSourceError(index, { reason: book });
      // One sheet takes the file's name; several keep their own after it,
      // shortening the file's part to fit Excel's 31 characters.
      for (const sheet of book) {
        const wanted =
          book.length === 1 ? base : `${base.slice(0, Math.max(8, 30 - sheet.name.length))} ${sheet.name}`;
        sheets.push({ ...sheet, name: name(wanted) });
      }
    }
    onProgress?.({ done: index + 1, total });
  }
  return {
    bytes: writeWorkbook(sheets),
    format: 'xlsx',
    rows: sheets.reduce((sum, sheet) => sum + rowsUsed(sheet), 0),
    sheets: sheets.length,
    alignedByName: false,
    delimiter: ',',
  };
}
