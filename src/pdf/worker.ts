/// <reference lib="webworker" />
import { inspectPdf, mergePdfs, MergeSourceError } from './core';
import { imageFormatOf } from './image';
import type { Request, Response } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

/**
 * A file's bytes, with a HEIC photo turned into a JPEG by the browser's own
 * decoder where it has one (Safari does). Where it doesn't, the HEIC bytes
 * are returned as they are, and the core reports them as unsupported.
 */
async function read(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (imageFormatOf(bytes) !== 'heic' || typeof OffscreenCanvas === 'undefined') return bytes;
  try {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/heic' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    return new Uint8Array(await jpeg.arrayBuffer());
  } catch {
    return bytes;
  }
}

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
      request.sources.map(({ file, password, allowPartial, rotation }) => ({
        read: () => read(file),
        password,
        allowPartial,
        rotation,
      })),
      (progress) => send({ id, type: 'progress', progress }),
      { pageSize: request.pageSize },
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
