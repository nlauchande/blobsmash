import { PDFDocument, StandardFonts } from 'pdf-lib';

/** Build a PDF whose pages each carry a recognisable label, e.g. "A1", "A2". */
export async function makePdf(label: string, pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pageCount; i++) {
    // Each page gets a distinct width so tests can tell pages apart by size.
    const page = doc.addPage([200 + label.charCodeAt(0) + i, 300]);
    page.drawText(`${label}${i}`, { x: 20, y: 150, size: 24, font });
  }
  return doc.save();
}

export async function pageWidths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => page.getWidth());
}

export const widthsOf = (label: string, pageCount: number) =>
  Array.from({ length: pageCount }, (_, i) => 200 + label.charCodeAt(0) + i + 1);
