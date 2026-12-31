// Acceptance tests for change 0017, row 1: a failed engine download is noticed.
import { describe, expect, it } from 'vitest';
import { OpenError } from '../../../src/filter/engine';
import { fetchEngine } from '../../../src/filter/engine-file';

const answer = (response: () => Response) => (async () => response()) as unknown as typeof fetch;

describe('fetchEngine', () => {
  it('rejects with a message to show when the network fails', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchEngine('./duckdb.wasm', down)).rejects.toBeInstanceOf(OpenError);
  });

  it('rejects on an error status', async () => {
    await expect(fetchEngine('./duckdb.wasm', answer(() => new Response('no', { status: 503 })))).rejects.toBeInstanceOf(OpenError);
  });

  it('rejects when the file is cut short', async () => {
    const cut = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([0, 97, 115, 109]));
            controller.error(new TypeError('network error'));
          },
        }),
      );
    await expect(fetchEngine('./duckdb.wasm', answer(cut))).rejects.toBeInstanceOf(OpenError);
  });

  it('resolves when the whole file arrives', async () => {
    const whole = () => new Response(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
    await expect(fetchEngine('./duckdb.wasm', answer(whole))).resolves.not.toThrow();
  });
});
