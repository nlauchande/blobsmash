import {
  concatTransformationMatrix,
  drawObject,
  EncryptedPDFError,
  PageSizes,
  ParseSpeeds,
  PDFArray,
  PDFDocument,
  PDFName,
  type PDFPage,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';
import { imageFormatOf, orientationSteps, readImage, type ImageInfo } from './image';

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
 * - `heic-unsupported`: a HEIC photo this browser couldn't turn into a JPEG.
 */
export type Problem =
  | {
      reason:
        | 'empty'
        | 'not-pdf'
        | 'locked'
        | 'wrong-password'
        | 'unsupported-protection'
        | 'heic-unsupported';
    }
  | { reason: 'damaged'; readablePages: number; declaredPages?: number };

export type InspectResult =
  | {
      ok: true;
      pageCount: number;
      /** The file was encrypted and has been opened; the merged copy won't be. */
      wasEncrypted: boolean;
      /** Set when pages were lost to damage and the caller accepted that. */
      declaredPages?: number;
      /** Set for a JPEG or PNG: its format and its size as it is meant to be seen. */
      image?: { format: 'jpeg' | 'png'; width: number; height: number };
    }
  | ({ ok: false } & Problem);

export interface OpenOptions {
  password?: string;
  /** Accept a damaged file that only yields some of its pages. */
  allowPartial?: boolean;
}

export type Rotation = 0 | 90 | 180 | 270;

export interface MergeSource extends OpenOptions {
  read: () => Promise<Uint8Array>;
  /** For images: a turn clockwise, on top of the image's own EXIF orientation. */
  rotation?: Rotation;
}

/** `a4`: each image on an A4 page, turned to match it. `image`: a page the image's size at 96 ppi. */
export type PageSize = 'a4' | 'image';

export interface MergeOptions {
  pageSize?: PageSize;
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

/** An image's size as it is meant to be seen, after EXIF orientation and an extra turn. */
function shownSize(info: ImageInfo, rotation: Rotation = 0): { width: number; height: number } {
  const { turn } = orientationSteps(info.orientation);
  const sideways = ((turn + rotation) / 90) % 2 === 1;
  return sideways
    ? { width: info.storedHeight, height: info.storedWidth }
    : { width: info.storedWidth, height: info.storedHeight };
}

/** Why image-like bytes can't be used, or the image's details. */
function readImageSource(bytes: Uint8Array): ImageInfo | Problem | undefined {
  const format = imageFormatOf(bytes);
  if (!format) return undefined;
  if (format === 'heic') return { reason: 'heic-unsupported' };
  return readImage(bytes) ?? { reason: 'not-pdf' };
}

/** Check that a file can be merged, and count its pages. Images count as one page. */
export async function inspectPdf(bytes: Uint8Array, options?: OpenOptions): Promise<InspectResult> {
  if (bytes.length === 0) return { ok: false, reason: 'empty' };
  const image = readImageSource(bytes);
  if (image && 'reason' in image) return { ok: false, ...image };
  if (image) {
    return {
      ok: true,
      pageCount: 1,
      wasEncrypted: false,
      image: { format: image.format, ...shownSize(image) },
    };
  }
  const opened = await open(bytes, options);
  return 'problem' in opened ? { ok: false, ...opened.problem } : opened.result;
}

type Matrix = [number, number, number, number, number, number];

/**
 * Put one image on a new page. An image is drawn into the unit square, top row
 * at the top; one matrix mirrors and turns it as its EXIF orientation says,
 * turns it again by `rotation`, then scales and centres it on the page.
 */
async function addImagePage(
  merged: PDFDocument,
  bytes: Uint8Array,
  info: ImageInfo,
  rotation: Rotation,
  pageSize: PageSize,
): Promise<void> {
  const embedded = info.format === 'jpeg' ? await merged.embedJpg(bytes) : await merged.embedPng(bytes);
  const shown = shownSize(info, rotation);

  let pageWidth: number;
  let pageHeight: number;
  if (pageSize === 'image') {
    pageWidth = shown.width * 0.75; // 96 pixels per inch
    pageHeight = shown.height * 0.75;
  } else {
    const [short, long] = PageSizes.A4;
    const landscape = shown.width > shown.height;
    pageWidth = landscape ? long : short;
    pageHeight = landscape ? short : long;
  }
  const scale = Math.min(pageWidth / shown.width, pageHeight / shown.height);
  const width = shown.width * scale;
  const height = shown.height * scale;
  const x = (pageWidth - width) / 2;
  const y = (pageHeight - height) / 2;

  const { mirror, turn } = orientationSteps(info.orientation);
  const total = ((turn + rotation) % 360) as Rotation;
  // Where a point (u, v) of the unit square ends up on the page.
  const place = (u: number, v: number): [number, number] => {
    if (mirror) u = 1 - u;
    const [p, q] =
      total === 90 ? [v, 1 - u] : total === 180 ? [1 - u, 1 - v] : total === 270 ? [1 - v, u] : [u, v];
    return [x + width * p, y + height * q];
  };
  const [e, f] = place(0, 0);
  const [ux, uy] = place(1, 0);
  const [vx, vy] = place(0, 1);
  const matrix: Matrix = [ux - e, uy - f, vx - e, vy - f, e, f];

  const page = merged.addPage([pageWidth, pageHeight]);
  const name = page.node.newXObject('Image', embedded.ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix), drawObject(name), popGraphicsState());
}

/**
 * Combine PDFs and images in the order given: a PDF adds all its pages, an
 * image adds one. Sources are read lazily, one at a time, so only one input
 * is held in memory alongside the output. The result is never encrypted,
 * even when a source was.
 */
export async function mergePdfs(
  sources: readonly MergeSource[],
  onProgress?: (progress: MergeProgress) => void,
  { pageSize = 'a4' }: MergeOptions = {},
): Promise<MergeResult> {
  const merged = await PDFDocument.create();
  merged.setProducer('blobsmash (pdf-lib)');
  merged.setCreator('blobsmash');

  for (const [index, source] of sources.entries()) {
    const bytes = await source.read();
    const image = bytes.length > 0 ? readImageSource(bytes) : undefined;
    if (image && 'reason' in image) throw new MergeSourceError(index, image);
    if (image) {
      try {
        await addImagePage(merged, bytes, image, source.rotation ?? 0, pageSize);
      } catch {
        throw new MergeSourceError(index, { reason: 'damaged', readablePages: 0 });
      }
      onProgress?.({ done: index + 1, total: sources.length });
      continue;
    }
    const opened = await open(bytes, source);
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
