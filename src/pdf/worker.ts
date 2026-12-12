/// <reference lib="webworker" />
import { inspectPdf, mergePdfs, MergeSourceError } from './core';
import type { Request, Response } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const read = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
const send = (message: Response, transfer: Transferable[] = []) =>
  self.postMessage(message, transfer);

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  const { id } = request;
  try {
    if (request.type === 'inspect') {
      const { password, allowPartial } = request;
      const result = await inspectPdf(await read(request.file), { password, allowPartial });
      send({ id, type: 'inspected', result });
      return;
    }
    const { bytes, pageCount } = await mergePdfs(
      request.sources.map(({ file, password, allowPartial }) => ({
        read: () => read(file),
        password,
        allowPartial,
      })),
      (progress) => send({ id, type: 'progress', progress }),
    );
    const buffer = bytes.buffer as ArrayBuffer;
    send({ id, type: 'merged', bytes: buffer, pageCount }, [buffer]);
  } catch (error) {
    if (error instanceof MergeSourceError) {
      send({ id, type: 'merge-failed', index: error.index, problem: error.problem });
    } else {
      send({ id, type: 'crashed', message: error instanceof Error ? error.message : String(error) });
    }
  }
};
