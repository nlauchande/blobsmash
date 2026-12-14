/// <reference lib="webworker" />
/** Writes matching rows to an .xlsx workbook off the main thread. */
import { rowsToSheet, writeWorkbook } from '../table/xlsx';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = ({ data }: MessageEvent<{ header: string[]; rows: string[][] }>) => {
  const bytes = writeWorkbook([rowsToSheet('Filtered', [data.header, ...data.rows])]);
  const buffer = bytes.buffer as ArrayBuffer;
  self.postMessage(buffer, [buffer]);
};
