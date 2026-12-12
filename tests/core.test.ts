import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { inspectPdf, mergePdfs, MergeSourceError, type MergeSource } from '../src/pdf/core';
import { fixture, makePdf, pageLabels, text } from './helpers';

const source = (bytes: Uint8Array, options: Omit<MergeSource, 'read'> = {}): MergeSource => ({
  read: () => Promise.resolve(bytes),
  ...options,
});

/** Chop the end off a PDF, as an interrupted download would. */
const truncate = (bytes: Uint8Array, keep: number) =>
  bytes.slice(0, Math.floor(bytes.length * keep));

describe('inspectPdf', () => {
  it('counts pages of a valid PDF', async () => {
    expect(await inspectPdf(await makePdf('A', 3))).toEqual({
      ok: true,
      pageCount: 3,
      wasEncrypted: false,
    });
  });

  it('tolerates junk around an otherwise sound PDF', async () => {
    const pdf = await makePdf('A', 2);
    const padded = new Uint8Array([...text('\r\n\r\n'), ...pdf, ...text('\n<!-- trailing -->')]);
    expect(await inspectPdf(padded)).toMatchObject({ ok: true, pageCount: 2 });
  });

  describe('files that are not usable PDFs', () => {
    it('flags an empty file', async () => {
      expect(await inspectPdf(new Uint8Array())).toEqual({ ok: false, reason: 'empty' });
    });

    it.each([
      ['plain text', text('just some text')],
      ['an HTML error page', text('<!doctype html><html><body>Sign in</body></html>')],
      ['a zip archive', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 1, 2, 3])],
    ])('flags %s as not a PDF', async (_, bytes) => {
      expect(await inspectPdf(bytes)).toEqual({ ok: false, reason: 'not-pdf' });
    });

    it('flags a PDF header with nothing behind it as damaged', async () => {
      expect(await inspectPdf(text('%PDF-1.7\n%âãÏÓ\n'))).toEqual({
        ok: false,
        reason: 'damaged',
        readablePages: 0,
      });
    });

    it('flags a truncated file whose structure is gone as damaged', async () => {
      const cut = truncate(await makePdf('A', 5), 0.1);
      expect(await inspectPdf(cut)).toEqual({ ok: false, reason: 'damaged', readablePages: 0 });
    });
  });

  describe('damaged files that are partly readable', () => {
    // The pages that made it into a truncated file still parse. The file
    // claims 5 pages; fewer are really there.
    const partial = async () => truncate(await makePdf('A', 5, { useObjectStreams: false }), 0.7);

    it('reports the loss instead of quietly dropping pages', async () => {
      const result = await inspectPdf(await partial());
      expect(result).toMatchObject({ ok: false, reason: 'damaged', declaredPages: 5 });
      if (result.ok || result.reason !== 'damaged') throw new Error('unreachable');
      expect(result.readablePages).toBeGreaterThan(0);
      expect(result.readablePages).toBeLessThan(5);
    });

    it('opens the surviving pages when asked to', async () => {
      const result = await inspectPdf(await partial(), { allowPartial: true });
      expect(result).toMatchObject({ ok: true, wasEncrypted: false, declaredPages: 5 });
      if (!result.ok) throw new Error('unreachable');
      expect(result.pageCount).toBeLessThan(5);
    });
  });

  describe('password-protected files', () => {
    const ciphers = ['rc4-128.pdf', 'aes-128.pdf', 'aes-256.pdf'];

    it.each(ciphers)('%s is locked until a password is given', async (name) => {
      expect(await inspectPdf(fixture(name))).toEqual({ ok: false, reason: 'locked' });
    });

    it.each(ciphers)('%s rejects the wrong password', async (name) => {
      expect(await inspectPdf(fixture(name), { password: 'nope' })).toEqual({
        ok: false,
        reason: 'wrong-password',
      });
    });

    it.each(ciphers)('%s opens with its password', async (name) => {
      expect(await inspectPdf(fixture(name), { password: 'secret' })).toEqual({
        ok: true,
        pageCount: 2,
        wasEncrypted: true,
      });
    });

    it('also accepts the owner password', async () => {
      expect(await inspectPdf(fixture('aes-256.pdf'), { password: 'owner' })).toMatchObject({
        ok: true,
        wasEncrypted: true,
      });
    });

    it('opens a restrictions-only file without asking for a password', async () => {
      expect(await inspectPdf(fixture('restricted.pdf'))).toEqual({
        ok: true,
        pageCount: 2,
        wasEncrypted: true,
      });
    });
  });
});

describe('mergePdfs', () => {
  it('concatenates pages in the order given', async () => {
    const a = await makePdf('A', 2);
    const b = await makePdf('B', 1);
    const c = await makePdf('C', 3);

    const { bytes, pageCount } = await mergePdfs([source(c), source(a), source(b)]);

    expect(pageCount).toBe(6);
    expect(await pageLabels(bytes)).toEqual(['C1', 'C2', 'C3', 'A1', 'A2', 'B1']);
  });

  it('allows the same file more than once', async () => {
    const a = await makePdf('A', 2);
    const { bytes } = await mergePdfs([source(a), source(a)]);
    expect(await pageLabels(bytes)).toEqual(['A1', 'A2', 'A1', 'A2']);
  });

  it('stamps the output as made by blobsmash', async () => {
    const a = await makePdf('A', 1);
    const { bytes } = await mergePdfs([source(a), source(a)]);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getProducer()).toBe('blobsmash (pdf-lib)');
  });

  it('reports progress after each file', async () => {
    const a = await makePdf('A', 1);
    const seen: string[] = [];
    await mergePdfs([source(a), source(a), source(a)], ({ done, total }) =>
      seen.push(`${done}/${total}`),
    );
    expect(seen).toEqual(['1/3', '2/3', '3/3']);
  });

  it('decrypts protected sources and writes an unprotected result', async () => {
    const a = await makePdf('A', 1);
    const { bytes } = await mergePdfs([
      source(fixture('rc4-128.pdf'), { password: 'secret' }),
      source(a),
      source(fixture('aes-128.pdf'), { password: 'secret' }),
      source(fixture('aes-256.pdf'), { password: 'secret' }),
      source(fixture('restricted.pdf')),
    ]);

    // Readable labels mean the page content was genuinely decrypted, and
    // loading without a password means the output isn't encrypted.
    expect(await pageLabels(bytes)).toEqual(['E1', 'E2', 'A1', 'E1', 'E2', 'E1', 'E2', 'E1', 'E2']);
    expect(await inspectPdf(bytes)).toMatchObject({ ok: true, wasEncrypted: false });
  });

  it('merges the surviving pages of a damaged file when allowed', async () => {
    const a = await makePdf('A', 1);
    // Try many cut points: wherever the file ends, every page that is kept
    // must still have its content, never a blank stand-in.
    const whole = await makePdf('D', 5, { useObjectStreams: false });
    let recovered = 0;
    for (let keep = 0.3; keep < 0.9; keep += 0.02) {
      const cut = truncate(whole, keep);
      const inspected = await inspectPdf(cut, { allowPartial: true });
      if (!inspected.ok) continue;
      const { bytes, pageCount } = await mergePdfs([source(a), source(cut, { allowPartial: true })]);
      expect(pageCount).toBe(inspected.pageCount + 1);
      expect(await pageLabels(bytes)).toEqual(
        ['A1', 'D1', 'D2', 'D3', 'D4', 'D5'].slice(0, pageCount),
      );
      recovered++;
    }
    expect(recovered).toBeGreaterThan(5);
  });

  describe('names the source that stopped the merge', () => {
    it.each([
      ['a non-PDF', () => source(text('nope')), { reason: 'not-pdf' }],
      ['a locked PDF', () => source(fixture('aes-256.pdf')), { reason: 'locked' }],
      [
        'a wrong password',
        () => source(fixture('aes-256.pdf'), { password: 'nope' }),
        { reason: 'wrong-password' },
      ],
    ])('%s', async (_, bad, problem) => {
      const a = await makePdf('A', 1);
      const error = await mergePdfs([source(a), bad(), source(a)]).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(MergeSourceError);
      expect(error).toMatchObject({ index: 1, problem });
    });

    it('a damaged PDF, unless partial pages were allowed', async () => {
      const a = await makePdf('A', 1);
      const cut = truncate(await makePdf('D', 5, { useObjectStreams: false }), 0.7);
      const error = await mergePdfs([source(a), source(cut)]).catch((e: unknown) => e);
      expect(error).toMatchObject({ index: 1, problem: { reason: 'damaged', declaredPages: 5 } });
    });
  });
});
