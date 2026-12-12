import {
  EncryptedPDFError,
  ParseSpeeds,
  PDFArray,
  PDFDocument,
  PDFName,
  type PDFPage,
  PDFStream,
} from '@cantoo/pdf-lib';

/**
 * Why a file can't be merged as-is.
 *
 * - `empty`: zero bytes.
 * - `not-pdf`: no PDF header; some other kind of file.
 * - `locked`: encrypted, and it needs a password we haven't been given.
 * - `wrong-password`: encrypted, and the password given doesn't open it.
 * - `unsupported-protection`: encrypted with something other than a password
 *   (for example a certificate), or an unknown cipher.
 * - `damaged`: a PDF, but broken. If `readablePages` is above zero, part of
 *   it survives and can still be merged with `allowPartial`.
 */
export type Problem =
  | { reason: 'empty' | 'not-pdf' | 'locked' | 'wrong-password' | 'unsupported-protection' }
  | { reason: 'damaged'; readablePages: number; declaredPages?: number };

export type InspectResult =
  | {
      ok: true;
      pageCount: number;
      /** The file was encrypted and has been opened; the merged copy won't be. */
      wasEncrypted: boolean;
      /** Set when pages were lost to damage and the caller accepted that. */
      declaredPages?: number;
    }
  | ({ ok: false } & Problem);

export interface OpenOptions {
  password?: string;
  /** Accept a damaged file that only yields some of its pages. */
  allowPartial?: boolean;
}

export interface MergeSource extends OpenOptions {
  read: () => Promise<Uint8Array>;
}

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
    readonly problem: Problem,
  ) {
    super(`Source ${index} could not be merged: ${problem.reason}`);
    this.name = 'MergeSourceError';
  }
}

type Opened =
  | { doc: PDFDocument; pageIndices: number[]; result: InspectResult & { ok: true } }
  | { problem: Problem };

// A worker has no UI to keep responsive, so don't pause between objects.
const LOAD = { updateMetadata: false, parseSpeed: ParseSpeeds.Fastest } as const;

const HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** Readers accept junk before the header, as long as it shows up early. */
function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024) - HEADER.length;
  for (let i = 0; i <= limit; i++) {
    if (HEADER.every((byte, offset) => bytes[i + offset] === byte)) return true;
  }
  return false;
}

/**
 * Whether a page's drawing instructions are actually in the file. When a
 * download is cut short, a page object can survive while the content it
 * points to does not; copying it would produce a silently blank page.
 */
function hasItsContent(doc: PDFDocument, page: PDFPage): boolean {
  const entry = page.node.get(PDFName.of('Contents'));
  if (entry === undefined) return true; // a genuinely empty page
  const contents = doc.context.lookup(entry);
  const parts = contents instanceof PDFArray ? contents.asArray() : [contents];
  // A stream that was cut off mid-way doesn't parse as a stream at all.
  return parts.every((part) => doc.context.lookup(part) instanceof PDFStream);
}

async function open(bytes: Uint8Array, options: OpenOptions = {}): Promise<Opened> {
  if (bytes.length === 0) return { problem: { reason: 'empty' } };
  if (!hasPdfHeader(bytes)) return { problem: { reason: 'not-pdf' } };

  let doc: PDFDocument;
  let wasEncrypted = false;
  try {
    doc = await PDFDocument.load(bytes, LOAD);
  } catch (error) {
    if (!(error instanceof EncryptedPDFError)) {
      return { problem: { reason: 'damaged', readablePages: 0 } };
    }
    wasEncrypted = true;
    try {
      // An empty password opens files that only restrict printing or
      // editing; anything stricter needs the real one.
      doc = await PDFDocument.load(bytes, { ...LOAD, password: options.password ?? '' });
    } catch (decryptError) {
      const message = decryptError instanceof Error ? decryptError.message : '';
      if (/needs password|password incorrect/i.test(message)) {
        return { problem: { reason: options.password ? 'wrong-password' : 'locked' } };
      }
      return { problem: { reason: 'unsupported-protection' } };
    }
  }

  // The parser is forgiving: a truncated or mangled file can load "fine" with
  // pages quietly missing. Compare the pages that are really all there
  // against the count the file declares, so that loss is never silent.
  let pageIndices: number[];
  let declaredPages: number;
  try {
    const pages = doc.getPages();
    pageIndices = pages.flatMap((page, index) => (hasItsContent(doc, page) ? [index] : []));
    declaredPages = Math.max(doc.catalog.Pages().Count().asNumber(), pages.length);
  } catch {
    return { problem: { reason: 'damaged', readablePages: 0 } };
  }
  const pageCount = pageIndices.length;
  if (pageCount === 0) return { problem: { reason: 'damaged', readablePages: 0 } };

  const incomplete = declaredPages > pageCount;
  if (incomplete && !options.allowPartial) {
    return { problem: { reason: 'damaged', readablePages: pageCount, declaredPages } };
  }
  return {
    doc,
    pageIndices,
    result: { ok: true, pageCount, wasEncrypted, ...(incomplete ? { declaredPages } : {}) },
  };
}

/** Check that a file can be merged, and count its pages. */
export async function inspectPdf(bytes: Uint8Array, options?: OpenOptions): Promise<InspectResult> {
  const opened = await open(bytes, options);
  return 'problem' in opened ? { ok: false, ...opened.problem } : opened.result;
}

/**
 * Concatenate PDFs in the order given. Sources are read lazily, one at a
 * time, so only one input is held in memory alongside the output. The result
 * is never encrypted, even when a source was.
 */
export async function mergePdfs(
  sources: readonly MergeSource[],
  onProgress?: (progress: MergeProgress) => void,
): Promise<MergeResult> {
  const merged = await PDFDocument.create();
  merged.setProducer('blobsmash (pdf-lib)');
  merged.setCreator('blobsmash');

  for (const [index, source] of sources.entries()) {
    const opened = await open(await source.read(), source);
    if ('problem' in opened) throw new MergeSourceError(index, opened.problem);
    try {
      const pages = await merged.copyPages(opened.doc, opened.pageIndices);
      for (const page of pages) merged.addPage(page);
    } catch {
      throw new MergeSourceError(index, { reason: 'damaged', readablePages: 0 });
    }
    onProgress?.({ done: index + 1, total: sources.length });
  }

  const bytes = await merged.save();
  return { bytes, pageCount: merged.getPageCount() };
}
