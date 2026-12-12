import { PDFDocument } from 'pdf-lib';

export type InspectResult =
  | { ok: true; pageCount: number }
  | { ok: false; message: string };

export interface MergeProgress {
  /** Number of source files fully copied so far. */
  done: number;
  total: number;
}

export interface MergeResult {
  bytes: Uint8Array;
  pageCount: number;
}

/** Thrown when one source file stops a merge; `index` points at the culprit. */
export class MergeSourceError extends Error {
  constructor(
    readonly index: number,
    message: string,
  ) {
    super(message);
    this.name = 'MergeSourceError';
  }
}

const UNREADABLE = "Couldn't read this file as a PDF.";

/** Check that a file can be merged, and count its pages. */
export async function inspectPdf(bytes: Uint8Array): Promise<InspectResult> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const pageCount = doc.getPageCount();
    if (pageCount === 0) return { ok: false, message: 'This PDF has no pages.' };
    return { ok: true, pageCount };
  } catch {
    return { ok: false, message: UNREADABLE };
  }
}

/**
 * Concatenate PDFs in the order given. Sources are read lazily, one at a
 * time, so only one input is held in memory alongside the output.
 */
export async function mergePdfs(
  sources: ReadonlyArray<() => Promise<Uint8Array>>,
  onProgress?: (progress: MergeProgress) => void,
): Promise<MergeResult> {
  const merged = await PDFDocument.create();
  merged.setProducer('blobsmash (pdf-lib)');
  merged.setCreator('blobsmash');

  for (const [index, read] of sources.entries()) {
    try {
      const doc = await PDFDocument.load(await read(), { updateMetadata: false });
      const pages = await merged.copyPages(doc, doc.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch {
      throw new MergeSourceError(index, UNREADABLE);
    }
    onProgress?.({ done: index + 1, total: sources.length });
  }

  const bytes = await merged.save();
  return { bytes, pageCount: merged.getPageCount() };
}
