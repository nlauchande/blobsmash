/**
 * Reads a CSV (or a sheet already turned into CSV) as plain text: which separator it uses, where
 * its header is, and every cell exactly as written. DuckDB's own CSV reader guesses types and
 * would turn "00123" into 123 and a date into its own format, so the rows are handed to it in a
 * safe wrapping it can't misread (see `wrap`), and unwrapped in SQL. Pure and DOM-free.
 */
import { quoteText } from '../filter/query';
import { decodeText } from '../table/csv';

const DELIMITERS = [',', ';', '\t', '|'];

export interface Layout {
  delimiter: string;
  /** Rows above the header that aren't part of the table, such as a report title. */
  preamble: string[];
  /** Which row (blank ones not counted) holds the names; -1 when the file has none. */
  headerRow: number;
  names: string[];
}

export interface ReadTable extends Layout {
  rows: number;
  /** Lines with nothing in them, left out. */
  blankLines: number;
  /** Rows with fewer or more cells than the header. */
  shortRows: number;
  longRows: number;
  /** The table for DuckDB: `r,c0,c1…`, cells wrapped. */
  csv: Blob;
}

export class ReadError extends Error {}

/** Characters that mean something to a CSV reader, and the private-use ones that stand in for them. */
const SPECIAL = ',"\n\r;\t|\'#\\';
const STAND_INS = Array.from(SPECIAL, (_, i) => String.fromCharCode(0xe000 + i)).join('');
const SPECIAL_RE = /[,"\n\r;\t|'#\\]/g;

/** A cell as `v` and its text with every special character replaced, so no CSV reader can misread it; empty stays empty. */
export const wrap = (cell: string) => (cell === '' ? '' : `v${cell.replace(SPECIAL_RE, (ch) => STAND_INS[SPECIAL.indexOf(ch)]!)}`);

/** SQL that undoes `wrap`. */
export const unwrapSql = (column: string) => `translate(substr(CAST(${column} AS VARCHAR), 2), ${quoteText(STAND_INS)}, ${quoteText(SPECIAL)})`;

export function toText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  for (let i = 0; i < Math.min(bytes.length, 4096); i++) if (bytes[i] === 0) throw new ReadError('This isn’t a text file, whatever its name says.');
  return decodeText(bytes);
}

/** Calls `each` with every row's cells, without keeping them. Stops when `each` returns false. */
export function eachRow(text: string, delimiter: string, each: (cells: string[]) => boolean | void): void {
  const n = text.length;
  let row: string[] = [];
  let i = 0;
  while (i <= n) {
    let cell: string;
    if (text[i] === '"') {
      cell = '';
      let from = ++i;
      for (;;) {
        const q = text.indexOf('"', from);
        if (q < 0) {
          cell += text.slice(i);
          i = n;
          break;
        }
        if (text[q + 1] === '"') {
          cell += text.slice(i, q + 1);
          i = from = q + 2;
          continue;
        }
        cell += text.slice(i, q);
        i = q + 1;
        break;
      }
      // Anything between the closing quote and the separator is kept as text.
      const from2 = i;
      while (i < n && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') i++;
      cell += text.slice(from2, i);
    } else {
      const start = i;
      while (i < n) {
        const ch = text[i];
        if (ch === delimiter || ch === '\n' || ch === '\r') break;
        i++;
      }
      cell = text.slice(start, i);
    }
    row.push(cell);
    if (i < n && text[i] === delimiter) {
      i++;
      continue;
    }
    const last = i >= n;
    if (!(last && row.length === 1 && row[0] === '') && each(row) === false) return;
    if (last) return;
    row = [];
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
  }
}

const filled = (row: string[]) => row.reduce((n, c) => n + (c.trim() === '' ? 0 : 1), 0);

function firstRows(text: string, delimiter: string, limit: number): string[][] {
  const rows: string[][] = [];
  eachRow(text, delimiter, (row) => {
    if (filled(row) > 0) rows.push(row);
    return rows.length < limit;
  });
  return rows;
}

/** The most common row width, and the share of rows that have it. */
function commonWidth(rows: string[][]): { width: number; share: number } {
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.length, (counts.get(row.length) ?? 0) + 1);
  const [width, n] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
  return { width, share: rows.length ? n / rows.length : 0 };
}

/** Values that no one uses as a column name. */
const looksLikeData = (cell: string) =>
  /^\s*(-?\d+([.,]\d+)?|\d{4}-\d{2}-\d{2}.*|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|[^\s@]+@[^\s@]+\.\w+)\s*$/.test(cell) && !/^\s*(19|20)\d\d\s*$/.test(cell);

/** Works out the separator, the lines above the table and the header from the first rows. */
export function layoutOf(text: string, keepPreamble = false): Layout {
  let best: { delimiter: string; rows: string[][]; width: number; score: number } | undefined;
  for (const delimiter of DELIMITERS) {
    const rows = firstRows(text, delimiter, 200);
    const { width, share } = commonWidth(rows);
    const score = width > 1 ? share * Math.min(width, 6) : 0;
    if (!best || score > best.score) best = { delimiter, rows, width, score };
  }
  const { delimiter, rows, width } = best!;
  if (rows.length === 0) throw new ReadError('This file is empty.');
  let at = 0;
  if (width > 1 && !keepPreamble) {
    // The header is the first row about as wide and as full as the rows under it.
    const found = rows.findIndex((row) => row.length >= width - 1 && filled(row) > width / 2);
    if (found > 0 && found <= 20) at = found;
  }
  const head = rows[at]!;
  const data = head.filter(looksLikeData).length;
  const below = rows.slice(at + 1, at + 20);
  const alike = head.filter((c, j) => looksLikeData(c) && below.some((row) => looksLikeData(row[j] ?? ''))).length;
  const headless = data > 0 && alike >= Math.max(1, head.length / 3) && below.length > 0;
  return {
    delimiter,
    preamble: rows.slice(0, at).map((row) => row.filter((c) => c.trim() !== '').join(' ')),
    headerRow: headless ? -1 : at,
    names: headless ? head.map(() => '') : head,
  };
}

/** Names for every column: trimmed, blank ones numbered, repeated ones told apart (case ignored, as DuckDB does). */
export function columnNames(raw: string[], width: number): string[] {
  const seen = new Set<string>();
  return Array.from({ length: width }, (_, i) => {
    const base = (raw[i] ?? '').replace(/\s+/g, ' ').trim() || `Column ${i + 1}`;
    let name = base;
    for (let k = 2; seen.has(name.toLowerCase()); k++) name = `${base} (${k})`;
    seen.add(name.toLowerCase());
    return name;
  });
}

/** Reads the whole text. `keepPreamble` treats the first line as the header, whatever it looks like. */
/** A letter or a note saved as .txt: sentences whose commas don't line up in columns. */
export const isProse = (t: Pick<ReadTable, 'names' | 'rows' | 'shortRows' | 'longRows'>) =>
  t.rows < 2000 && (t.names.length === 1 || t.shortRows + t.longRows > 0) && t.names.some((n) => n.split(/\s+/).length >= 4);

export function readTable(text: string, keepPreamble = false): ReadTable {
  const layout = layoutOf(text, keepPreamble);
  const skip = layout.headerRow === -1 ? layout.preamble.length : layout.headerRow + 1;
  let width = layout.names.length;
  let seen = 0;
  let rows = 0;
  let blankLines = 0;
  let shortRows = 0;
  let longRows = 0;
  const parts: string[] = [];
  let buffer: string[] = [];
  const headWidth = width;
  // The widest row decides the number of columns, so nothing past the header is lost.
  let above = skip;
  eachRow(text, layout.delimiter, (row) => {
    if (above > 0) {
      if (filled(row) > 0) above--;
      return;
    }
    let w = row.length;
    while (w > width && row[w - 1]!.trim() === '') w--;
    if (w > width) width = w;
  });
  const names = columnNames(layout.names, width);
  eachRow(text, layout.delimiter, (row) => {
    if (filled(row) === 0) {
      blankLines++;
      return;
    }
    if (seen++ < skip) return;
    rows++;
    if (row.length < headWidth) shortRows++;
    if (row.length > headWidth && row.slice(headWidth).some((c) => c.trim() !== '')) longRows++;
    let line = String(rows);
    for (let j = 0; j < width; j++) line += `,${wrap(row[j] ?? '')}`;
    buffer.push(line);
    if (buffer.length === 20_000) {
      parts.push(buffer.join('\n'), '\n');
      buffer = [];
    }
  });
  if (rows === 0) throw new ReadError('This file has a header but no rows.');
  parts.push(buffer.join('\n'), '\n');
  const header = `r,${names.map((_, i) => `c${i}`).join(',')}\n`;
  return { ...layout, names, rows, blankLines, shortRows, longRows, csv: new Blob([header, ...parts], { type: 'text/csv' }) };
}
