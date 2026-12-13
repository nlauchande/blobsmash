/// <reference lib="webworker" />
import { inspectTable, mergeTables, TableSourceError } from './core';
import type { TableRequest, TableResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const read = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
const send = (message: TableResponse, transfer: Transferable[] = []) => self.postMessage(message, transfer);

// Spreadsheets get their own worker, so a big CSV never holds up PDF work
// (and the PDF libraries are never loaded just to combine spreadsheets).
self.onmessage = async ({ data: request }: MessageEvent<TableRequest>) => {
  const { id } = request;
  try {
    if (request.type === 'inspect') {
      send({ id, type: 'inspected', result: inspectTable(request.kind, await read(request.file)) });
      return;
    }
    const { bytes, ...result } = await mergeTables(
      request.sources.map(({ kind, file }) => ({ kind, name: file.name, read: () => read(file) })),
      (progress) => send({ id, type: 'progress', progress }),
    );
    const buffer = bytes.buffer as ArrayBuffer;
    send({ id, type: 'merged', bytes: buffer, ...result }, [buffer]);
  } catch (error) {
    if (error instanceof TableSourceError) {
      send({ id, type: 'merge-failed', index: error.index, problem: error.problem });
    } else {
      send({ id, type: 'crashed', message: error instanceof Error ? error.message : String(error) });
    }
  }
};
