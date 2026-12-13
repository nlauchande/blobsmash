import type { InspectResult, MergeProgress, PageSize, Problem } from './core';
import type { FileSource, Request, Response } from './protocol';

export type { FileSource };

export type MergeOutcome =
  | { ok: true; blob: Blob; pageCount: number }
  | { ok: false; index: number; problem: Problem };

interface Pending {
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: MergeProgress) => void;
}

// PDF parsing is CPU-heavy, so it lives in a worker and the page stays
// responsive while large files are read or merged.
let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Response>) => {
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
    // The worker itself died (out of memory, failed to load). Fail every
    // outstanding call and start a fresh worker next time.
    const error = new Error(event.message || 'The PDF worker stopped unexpectedly.');
    for (const call of pending.values()) call.reject(error);
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

type RequestBody = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;

function call(body: RequestBody, onProgress?: (progress: MergeProgress) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, ...body } as Request);
  });
}

export async function inspect(source: FileSource): Promise<InspectResult> {
  const response = await call({ type: 'inspect', ...source });
  if (response.type !== 'inspected') throw new Error('Unexpected worker response.');
  return response.result;
}

export async function merge(
  sources: FileSource[],
  onProgress?: (progress: MergeProgress) => void,
  pageSize: PageSize = 'a4',
): Promise<MergeOutcome> {
  const response = await call({ type: 'merge', sources, pageSize }, onProgress);
  if (response.type === 'merged') {
    const blob = new Blob([response.bytes], { type: 'application/pdf' });
    return { ok: true, blob, pageCount: response.pageCount };
  }
  if (response.type === 'merge-failed') {
    return { ok: false, index: response.index, problem: response.problem };
  }
  throw new Error('Unexpected worker response.');
}
