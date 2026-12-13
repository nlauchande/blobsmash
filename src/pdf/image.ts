/**
 * Reading just enough of an image file to place it on a PDF page: its format,
 * its size and, for JPEG, the EXIF orientation that says how to turn it.
 * No pixels are decoded here; pdf-lib embeds JPEG and PNG bytes as they are.
 */

export type ImageFormat = 'jpeg' | 'png' | 'heic';

export interface ImageInfo {
  format: 'jpeg' | 'png';
  /** Stored size in pixels, before any EXIF orientation. */
  storedWidth: number;
  storedHeight: number;
  /** EXIF orientation, 1 to 8; 1 means as stored. */
  orientation: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'heif']);

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/** What kind of image the bytes are, by their first bytes; undefined if none of these. */
export function imageFormatOf(bytes: Uint8Array): ImageFormat | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) return 'png';
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp' && HEIC_BRANDS.has(ascii(bytes, 8, 4))) {
    return 'heic';
  }
  return undefined;
}

/** Size and orientation of a JPEG or PNG; undefined if the header can't be read. */
export function readImage(bytes: Uint8Array): ImageInfo | undefined {
  const format = imageFormatOf(bytes);
  if (format === 'png') return readPng(bytes);
  if (format === 'jpeg') return readJpeg(bytes);
  return undefined;
}

function readPng(bytes: Uint8Array): ImageInfo | undefined {
  if (bytes.length < 24 || ascii(bytes, 12, 4) !== 'IHDR') return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const storedWidth = view.getUint32(16);
  const storedHeight = view.getUint32(20);
  if (!storedWidth || !storedHeight) return undefined;
  return { format: 'png', storedWidth, storedHeight, orientation: 1 };
}

/** Start-of-frame markers carry the size; C4, C8 and CC are other segments. */
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

function readJpeg(bytes: Uint8Array): ImageInfo | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let orientation = 1;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return undefined;
    const marker = bytes[offset + 1]!;
    if (marker === 0xff) {
      offset++; // fill byte
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return undefined; // end, or scan before any frame
    const length = view.getUint16(offset + 2);
    if (length < 2) return undefined;
    if (marker === 0xe1) orientation = exifOrientation(bytes, offset + 4, length - 2) ?? orientation;
    if (isStartOfFrame(marker)) {
      if (offset + 9 > bytes.length) return undefined;
      const storedHeight = view.getUint16(offset + 5);
      const storedWidth = view.getUint16(offset + 7);
      if (!storedWidth || !storedHeight) return undefined;
      return { format: 'jpeg', storedWidth, storedHeight, orientation };
    }
    offset += 2 + length;
  }
  return undefined;
}

/** The Orientation tag (0x0112) from an APP1 Exif segment. */
function exifOrientation(bytes: Uint8Array, start: number, length: number): number | undefined {
  if (length < 14 || ascii(bytes, start, 6) !== 'Exif\0\0') return undefined;
  const tiff = start + 6;
  const end = start + length;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = ascii(bytes, tiff, 2);
  if (order !== 'II' && order !== 'MM') return undefined;
  const little = order === 'II';
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return undefined;
  const entries = view.getUint16(ifd, little);
  for (let i = 0; i < entries; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return undefined;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 1 && value <= 8 ? value : undefined;
  }
  return undefined;
}

/**
 * How to show an image stored with an EXIF orientation: mirror it left to
 * right first or not, then turn it clockwise by `turn` degrees.
 */
export function orientationSteps(orientation: number): { mirror: boolean; turn: 0 | 90 | 180 | 270 } {
  switch (orientation) {
    case 2:
      return { mirror: true, turn: 0 };
    case 3:
      return { mirror: false, turn: 180 };
    case 4:
      return { mirror: true, turn: 180 };
    case 5:
      return { mirror: true, turn: 270 };
    case 6:
      return { mirror: false, turn: 90 };
    case 7:
      return { mirror: true, turn: 90 };
    case 8:
      return { mirror: false, turn: 270 };
    default:
      return { mirror: false, turn: 0 };
  }
}
