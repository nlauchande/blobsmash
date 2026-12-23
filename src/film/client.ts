import type { FilmRequest, FilmResponse } from './protocol';

type Body = FilmRequest extends infer R ? (R extends FilmRequest ? Omit<R, 'id'> : never) : never;

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (response: FilmResponse) => void; reject: (error: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<FilmResponse>) => {
    const call = pending.get(data.id);
    pending.delete(data.id);
    if (data.type === 'crashed') call?.reject(new Error(data.message));
    else call?.resolve(data);
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'The film worker stopped unexpectedly.');
    for (const call of pending.values()) call.reject(error);
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

export function ask(body: Body): Promise<FilmResponse> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, ...body } as FilmRequest);
  });
}
