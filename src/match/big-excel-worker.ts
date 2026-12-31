/// <reference lib="webworker" />
/**
 * Writes a big workbook off the main thread. The first message names the
 * sheets; then each sheet's rows arrive a piece at a time. Every message is
 * answered when it is written, the last one with the finished file.
 */
import { parseCsv } from '../table/csv';
import { BigWorkbook } from './big-workbook';

declare const self: DedicatedWorkerGlobalScope;

export type BigExcelRequest = { sheets: string[] } | { nextSheet: true } | { rows: string[][] } | { csv: Uint8Array } | { finish: true };

const parts: Blob[] = [];
let waiting: Uint8Array[] = [];
let size = 0;
/** Hands what is written so far to the browser, which can keep it on disk. */
const flush = () => {
  parts.push(new Blob(waiting as BlobPart[]));
  waiting = [];
  size = 0;
};
let book: BigWorkbook;

self.onmessage = ({ data }: MessageEvent<BigExcelRequest>) => {
  if ('sheets' in data) {
    book = new BigWorkbook(data.sheets, (bytes) => {
      waiting.push(bytes);
      if ((size += bytes.length) > 16_000_000) flush();
    });
  } else if ('nextSheet' in data) book.nextSheet();
  else if ('rows' in data) book.addRows(data.rows);
  else if ('csv' in data) book.addRows(parseCsv(new TextDecoder('utf-8', { ignoreBOM: true }).decode(data.csv), ','));
  else {
    book.finish();
    flush();
    self.postMessage(new Blob(parts));
    return;
  }
  self.postMessage(null);
};
