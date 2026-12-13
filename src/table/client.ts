import type { TableInspectResult, TableProblem, TableProgress } from './core';
import type { TableFile, TableRequest, TableResponse } from './protocol';

export type { TableFile };

export type TableMergeOutcome =
  | {
      ok: true;
      blob: Blob;
      format: 'csv' | 'xlsx';
      rows: number;
      sheets: number;
      alignedByName: boolean;
      delimiter: string;
    }
  | { ok: false; index: number; problem: TableProblem };

interface Pending {
  resolve: (response: TableResponse) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: TableProgress) => void;
}

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<TableResponse>) => {
    const call = pending.get(data.id);
    if (!call) return;
    if (data.type === 'progress') {
      call.onProgress?.(data.progress);
      return;
    }
    pending.delete(data.id);
    if (data.type === 'crashed') call.reject(new Error(data.message));
    else call.resolve(data);
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'The spreadsheet worker stopped unexpectedly.');
    for (const call of pending.values()) call.reject(error);
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

type RequestBody = TableRequest extends infer R ? (R extends TableRequest ? Omit<R, 'id'> : never) : never;

function call(body: RequestBody, onProgress?: (progress: TableProgress) => void): Promise<TableResponse> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, ...body } as TableRequest);
  });
}

export async function inspectTable(source: TableFile): Promise<TableInspectResult> {
  const response = await call({ type: 'inspect', ...source });
  if (response.type !== 'inspected') throw new Error('Unexpected worker response.');
  return response.result;
}

const MIME = {
  csv: 'text/csv;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export async function mergeTables(
  sources: TableFile[],
  onProgress?: (progress: TableProgress) => void,
): Promise<TableMergeOutcome> {
  const response = await call({ type: 'merge', sources }, onProgress);
  if (response.type === 'merged') {
    const { bytes, format, rows, sheets, alignedByName, delimiter } = response;
    return { ok: true, blob: new Blob([bytes], { type: MIME[format] }), format, rows, sheets, alignedByName, delimiter };
  }
  if (response.type === 'merge-failed') return { ok: false, index: response.index, problem: response.problem };
  throw new Error('Unexpected worker response.');
}
