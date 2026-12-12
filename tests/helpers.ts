import { readFileSync } from 'node:fs';
import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
  StandardFonts,
} from '@cantoo/pdf-lib';

/** Build a PDF whose pages each carry a recognisable label: "A1", "A2", … */
export async function makePdf(
  label: string,
  pageCount: number,
  { useObjectStreams = true } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pageCount; i++) {
    doc.addPage([300, 400]).drawText(`${label}${i}`, { x: 20, y: 200, size: 24, font });
  }
  return doc.save({ useObjectStreams });
}

/**
 * Read back the label drawn on each page. This decodes the page content
 * itself, so it proves the content survived (and, for encrypted sources, was
 * really decrypted) rather than just counting pages.
 */
export async function pageLabels(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => doc.context.lookup(ref))
        : [contents];
    const operators = streams
      .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
      .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1'))
      .join('\n');
    // Standard-font text is written as hex: `<4131> Tj` draws "A1".
    return [...operators.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)]
      .map((match) => Buffer.from(match[1]!, 'hex').toString('latin1'))
      .join('');
  });
}

export const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

export const text = (value: string) => new TextEncoder().encode(value);
