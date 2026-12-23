/// <reference lib="webworker" />
/** Reads one CSV or Excel file as plain text off the main thread, and packs downloads into a zip. */
import { zipSync } from 'fflate';
import { ExcelError, listSheets, sheetToCsv } from '../filter/excel';
import { ReadError, readTable, toText, type ReadTable } from './read';

declare const self: DedicatedWorkerGlobalScope;

export type WorkerRequest =
  | { type: 'read'; file: File; excel: boolean; /** Excel only: read just this sheet. */ sheet?: number; keepPreamble?: boolean }
  | { type: 'zip'; files: { name: string; bytes: Uint8Array }[] };
export type WorkerResponse =
  | { ok: true; tables: { table: ReadTable; sheet?: { index: number; name: string } }[]; problems: string[] }
  | { ok: true; zip: Uint8Array }
  | { ok: false; problem: string };

/** One string can't hold much more than this in a browser. */
const MAX_BYTES = 400 * 1024 * 1024;

function read({ file, excel, sheet, keepPreamble }: Extract<WorkerRequest, { type: 'read' }>, bytes: Uint8Array): WorkerResponse {
  if (!excel) {
    const table = readTable(toText(bytes), keepPreamble);
    if (table.names.length === 1 && /\.txt$/i.test(file.name) && table.rows < 2000 && /\S+\s+\S+\s+\S+\s+\S+/.test(table.names[0]!)) throw new ReadError('This is a text document, not a table.');
    return { ok: true, tables: [{ table }], problems: [] };
  }
  const sheets = listSheets(bytes);
  if (sheets.length === 0) throw new ReadError('This workbook has no data.');
  const tables: Extract<WorkerResponse, { tables: unknown }>['tables'] = [];
  const problems: string[] = [];
  for (const { index, name } of sheets) {
    if (sheet !== undefined && index !== sheet) continue;
    try {
      tables.push({ table: readTable(sheetToCsv(bytes, index), keepPreamble), sheet: { index, name } });
    } catch (error) {
      // One odd sheet doesn't stop the others.
      problems.push(`Sheet “${name}”: ${error instanceof ReadError ? error.message : 'it could not be read.'}`);
    }
  }
  if (!tables.length) throw new ReadError(problems[0] ?? 'This workbook has no data.');
  return { ok: true, tables, problems };
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    if (data.type === 'zip') {
      const zip = zipSync(Object.fromEntries(data.files.map((f) => [f.name, f.bytes])), { level: 6 });
      self.postMessage({ ok: true, zip } satisfies WorkerResponse, [zip.buffer as ArrayBuffer]);
      return;
    }
    if (data.file.size > MAX_BYTES) throw new ReadError('This file is over 400 MB, too big for the detective. Filter rows and Match two files can still open it.');
    if (data.file.size === 0) throw new ReadError('This file is empty.');
    self.postMessage(read(data, new Uint8Array(await data.file.arrayBuffer())));
  } catch (error) {
    const problem =
      error instanceof ReadError ? error.message : error instanceof ExcelError ? (error.problem === 'empty' ? 'This workbook has no data.' : 'This doesn’t look like an .xlsx workbook. It may be damaged, or locked with a password.') : 'This file could not be read.';
    self.postMessage({ ok: false, problem } satisfies WorkerResponse);
  }
};
