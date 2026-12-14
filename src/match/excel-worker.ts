/// <reference lib="webworker" />
/** Writes a match result, or a reconciliation report with a sheet per group, off the main thread. */
import { rowsToSheet, writeWorkbook } from '../table/xlsx';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = ({ data }: MessageEvent<{ name: string; rows: string[][] }[]>) => {
  const bytes = writeWorkbook(data.map((sheet) => rowsToSheet(sheet.name.slice(0, 31), sheet.rows)));
  const buffer = bytes.buffer as ArrayBuffer;
  self.postMessage(buffer, [buffer]);
};
