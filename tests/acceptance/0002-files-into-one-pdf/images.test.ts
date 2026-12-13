// Acceptance tests for change 0002: Files into one PDF. Rows 6 to 12 of spec.md.
import { readFileSync } from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { inspectPdf, mergePdfs, type MergeSource } from '../../../src/pdf/core';
import { makePdf } from '../../helpers';

const image = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

/** landscape.jpg is 300 × 200. sideways-exif6.jpg is stored 300 × 200 but tagged to show as 200 × 300. small.png is 400 × 300. */
const landscape = image('landscape.jpg');
const sideways = image('sideways-exif6.jpg');
const png = image('small.png');

const source = (bytes: Uint8Array, extra: Partial<MergeSource> = {}): MergeSource => ({
  read: () => Promise.resolve(bytes),
  ...extra,
});

const A4 = { short: 595.28, long: 841.89 };

/** Each page's size as it is shown, after any /Rotate on the page. */
async function shownSizes(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const { width, height } = page.getSize();
    const turned = page.getRotation().angle % 180 !== 0;
    return turned ? { width: height, height: width } : { width, height };
  });
}

describe('inspecting images', () => {
  it('inspects a JPEG', async () => {
    expect(await inspectPdf(landscape)).toEqual({
      ok: true,
      pageCount: 1,
      wasEncrypted: false,
      image: { format: 'jpeg', width: 300, height: 200 },
    });
  });

  it('reads by content', async () => {
    // The core never sees the name; a PNG saved as "scan.jpg" is still a PNG.
    expect(await inspectPdf(png)).toMatchObject({ ok: true, image: { format: 'png', width: 400, height: 300 } });
  });

  it('honours EXIF orientation', async () => {
    expect(await inspectPdf(sideways)).toMatchObject({ ok: true, image: { width: 200, height: 300 } });
  });

  it("HEIC the browser couldn't decode", async () => {
    const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic'), ...new Array(12).fill(0)]);
    expect(await inspectPdf(heic)).toEqual({ ok: false, reason: 'heic-unsupported' });
  });
});

describe('combining', () => {
  it('A4 pages in list order', async () => {
    const pdf = await makePdf('A', 2); // two 300 × 400 pages
    const { bytes, pageCount } = await mergePdfs(
      [source(pdf), source(landscape), source(sideways)],
      undefined,
      { pageSize: 'a4' },
    );
    expect(pageCount).toBe(4);
    const sizes = await shownSizes(bytes);
    expect(sizes[0]).toEqual({ width: 300, height: 400 });
    expect(sizes[1]).toEqual({ width: 300, height: 400 });
    expect(sizes[2]!.width).toBeCloseTo(A4.long, 1);
    expect(sizes[2]!.height).toBeCloseTo(A4.short, 1);
    expect(sizes[3]!.width).toBeCloseTo(A4.short, 1);
    expect(sizes[3]!.height).toBeCloseTo(A4.long, 1);
    // Both images are really in the file, not just blank pages.
    const images = Buffer.from(bytes).toString('latin1').match(/\/Subtype\s*\/Image/g) ?? [];
    expect(images.length).toBeGreaterThanOrEqual(2);
  });

  it('image-size pages', async () => {
    const { bytes } = await mergePdfs([source(landscape), source(sideways), source(png)], undefined, {
      pageSize: 'image',
    });
    expect(await shownSizes(bytes)).toEqual([
      { width: 225, height: 150 },
      { width: 150, height: 225 },
      { width: 300, height: 225 },
    ]);
  });

  it('rotation', async () => {
    const { bytes } = await mergePdfs(
      [source(landscape, { rotation: 90 }), source(landscape, { rotation: 180 })],
      undefined,
      { pageSize: 'image' },
    );
    expect(await shownSizes(bytes)).toEqual([
      { width: 150, height: 225 },
      { width: 225, height: 150 },
    ]);
  });
});
