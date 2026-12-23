/// <reference lib="webworker" />
import { Desk } from './desk';
import type { FilmRequest, FilmResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const send = (message: FilmResponse) => self.postMessage(message);
const desk = new Desk();

// Reading, checking and choosing the story all happen here, off the page's own thread.
self.onmessage = async ({ data: request }: MessageEvent<FilmRequest>) => {
  const { id } = request;
  try {
    if (request.type === 'rows') return send({ id, type: 'rows', ...desk.rows(request.fact) });
    if (request.type === 'csv') return send({ id, type: 'csv', text: desk.csv(request.fact) });
    const result =
      request.type === 'open'
        ? desk.open(request.file.name, new Uint8Array(await request.file.arrayBuffer()), request.sheet)
        : desk.retell(request.measure, request.lead);
    if (typeof result === 'string') send({ id, type: 'problem', problem: result });
    else send({ id, type: 'film', ...result });
  } catch (error) {
    send({ id, type: 'crashed', message: error instanceof Error ? error.message : String(error) });
  }
};
