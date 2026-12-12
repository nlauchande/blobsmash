import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { inspectPdf, mergePdfs, MergeSourceError } from '../src/pdf/core';
import { makePdf, pageWidths, widthsOf } from './helpers';

const lazy = (bytes: Uint8Array) => () => Promise.resolve(bytes);
const text = (value: string) => new TextEncoder().encode(value);

describe('inspectPdf', () => {
  it('counts pages of a valid PDF', async () => {
    expect(await inspectPdf(await makePdf('A', 3))).toEqual({ ok: true, pageCount: 3 });
  });

  it('rejects something that is not a PDF', async () => {
    const result = await inspectPdf(text('just some text'));
    expect(result.ok).toBe(false);
  });
});

describe('mergePdfs', () => {
  it('concatenates pages in the order given', async () => {
    const a = await makePdf('A', 2);
    const b = await makePdf('B', 1);
    const c = await makePdf('C', 3);

    const { bytes, pageCount } = await mergePdfs([lazy(c), lazy(a), lazy(b)]);

    expect(pageCount).toBe(6);
    expect(await pageWidths(bytes)).toEqual([
      ...widthsOf('C', 3),
      ...widthsOf('A', 2),
      ...widthsOf('B', 1),
    ]);
  });

  it('stamps the output as made by blobsmash', async () => {
    const a = await makePdf('A', 1);
    const { bytes } = await mergePdfs([lazy(a), lazy(a)]);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getProducer()).toBe('blobsmash (pdf-lib)');
  });

  it('allows the same file more than once', async () => {
    const a = await makePdf('A', 2);
    const { pageCount } = await mergePdfs([lazy(a), lazy(a)]);
    expect(pageCount).toBe(4);
  });

  it('reports progress after each file', async () => {
    const a = await makePdf('A', 1);
    const seen: string[] = [];
    await mergePdfs([lazy(a), lazy(a), lazy(a)], ({ done, total }) => seen.push(`${done}/${total}`));
    expect(seen).toEqual(['1/3', '2/3', '3/3']);
  });

  it('names the source that failed', async () => {
    const a = await makePdf('A', 1);
    const error = await mergePdfs([lazy(a), lazy(text('nope')), lazy(a)]).catch((e) => e);
    expect(error).toBeInstanceOf(MergeSourceError);
    expect(error.index).toBe(1);
  });
});
