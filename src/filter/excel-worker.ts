/// <reference lib="webworker" />
/**
 * Turns the first visible sheet of an .xlsx workbook into CSV text, so DuckDB
 * can read it. Uses blobsmash's own reader (src/table/xlsx.ts) rather than
 * DuckDB's excel extension, which would be fetched from extensions.duckdb.org
 * and the page's CSP rightly blocks that.
 */
import { toCsv } from '../table/csv';
import { readWorkbook, rowsUsed, type Cell } from '../table/xlsx';

declare const self: DedicatedWorkerGlobalScope;

export type ExcelToCsvResponse =
  | { ok: true; csv: ArrayBuffer; sheet: string; sheets: number }
  | { ok: false; problem: string };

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

self.onmessage = async ({ data: file }: MessageEvent<Blob>) => {
  const book = readWorkbook(new Uint8Array(await file.arrayBuffer()));
  if (typeof book === 'string') {
    self.postMessage({ ok: false, problem: book } satisfies ExcelToCsvResponse);
    return;
  }
  const sheet = book.find((s) => !s.hidden && s.cells.length > 0) ?? book[0]!;
  const width = sheet.cells.reduce((max, c) => Math.max(max, c.col + 1), 0);
  const rows = Array.from({ length: rowsUsed(sheet) }, () => new Array<string>(width).fill(''));
  for (const cell of sheet.cells) rows[cell.row]![cell.col] = text(cell);
  const csv = new TextEncoder().encode(toCsv(rows)).buffer as ArrayBuffer;
  self.postMessage({ ok: true, csv, sheet: sheet.name, sheets: book.length } satisfies ExcelToCsvResponse, [csv]);
};
