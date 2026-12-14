/// <reference lib="webworker" />
/** Lists a workbook's sheets, or turns one into CSV for DuckDB, off the main thread. */
import { ExcelError, listSheets, sheetToCsv, type SheetInfo } from './excel';

declare const self: DedicatedWorkerGlobalScope;

export type ExcelRequest = { file: Blob; sheet?: number };
export type ExcelResponse =
  | { ok: true; csv: ArrayBuffer; sheets: SheetInfo[]; sheet: number }
  | { ok: false; problem: string };

self.onmessage = async ({ data }: MessageEvent<ExcelRequest>) => {
  try {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    const sheets = listSheets(bytes);
    if (sheets.length === 0) throw new ExcelError('empty');
    const sheet = data.sheet ?? sheets[0]!.index;
    const csv = new TextEncoder().encode(sheetToCsv(bytes, sheet)).buffer as ArrayBuffer;
    self.postMessage({ ok: true, csv, sheets, sheet } satisfies ExcelResponse, [csv]);
  } catch (error) {
    self.postMessage({ ok: false, problem: error instanceof ExcelError ? error.problem : String(error) } satisfies ExcelResponse);
  }
};
