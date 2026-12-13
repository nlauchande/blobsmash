/**
 * Reading, writing and stacking CSV files. Pure functions with no DOM, so they
 * run in the table worker and in tests alike.
 */

export type Delimiter = ',' | ';' | '\t' | '|';
export type Row = string[];

export interface CsvTable {
  rows: Row[];
  delimiter: Delimiter;
}

/**
 * Text from a file's bytes. UTF-8 (with or without a byte order mark) is by far
 * the most common; anything that isn't valid UTF-8 is most likely an older
 * Windows export, so read it as Windows-1252 rather than show garbled text.
 */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Binary files (zips, images, PDFs) have NUL bytes early on; text files don't. */
export function looksBinary(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, 4096);
  for (let i = 0; i < end; i++) if (bytes[i] === 0) return true;
  return false;
}

/**
 * Picks the separator from the first line, ignoring anything inside quotes.
 * Spreadsheets in many European locales save with semicolons.
 */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && char in counts) counts[char as Delimiter]++;
  }
  let best: Delimiter = ',';
  for (const delimiter of [';', '\t', '|'] as const) {
    if (counts[delimiter] > counts[best]) best = delimiter;
  }
  return best;
}

/** RFC 4180, plus the usual leniency: any line ending, and stray quotes kept as text. */
export function parseCsv(text: string, delimiter: Delimiter = detectDelimiter(text)): Row[] {
  const rows: Row[] = [];
  let row: Row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const n = text.length;

  const endRow = () => {
    row.push(field);
    field = '';
    rows.push(row);
    row = [];
  };

  while (i < n) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += char;
      }
      i++;
      continue;
    }
    if (char === '"' && field === '') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      endRow();
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else {
      field += char;
    }
    i++;
  }
  // A final line without a line break; a file that ends with one adds nothing.
  if (field !== '' || row.length > 0 || quoted) endRow();
  return rows;
}

function quote(field: string, delimiter: Delimiter): string {
  return field.includes(delimiter) || /["\r\n]/.test(field) || /^\s|\s$/.test(field)
    ? `"${field.replace(/"/g, '""')}"`
    : field;
}

export function toCsv(rows: Row[], delimiter: Delimiter = ','): string {
  return rows.map((row) => row.map((field) => quote(field, delimiter)).join(delimiter)).join('\r\n') + '\r\n';
}

export interface StackResult {
  rows: Row[];
  /** The header rows differed, so columns were lined up by name. */
  alignedByName: boolean;
}

/**
 * The header row with repeated names told apart ("Note", "Note#2"), so two
 * columns that share a name each keep their own place.
 */
function columnKeys(header: Row): string[] {
  const seen = new Map<string, number>();
  return header.map((name) => {
    const base = name.trim();
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  });
}

const sameHeader = (a: Row, b: Row) =>
  a.length === b.length && a.every((name, i) => name.trim() === b[i]!.trim());

/**
 * Stacks tables that each start with a header row into one table with a single
 * header. When every file has the same header the rows simply follow on. When
 * they differ, columns are matched by name: the result has every column from
 * every file, in the order first seen, and cells a file doesn't have are blank.
 */
export function stackTables(tables: Row[][]): StackResult {
  const withRows = tables.filter((rows) => rows.length > 0);
  const first = withRows[0];
  if (!first) return { rows: [], alignedByName: false };
  const header = first[0]!;

  if (withRows.every((rows) => sameHeader(rows[0]!, header))) {
    return { rows: [header, ...withRows.flatMap((rows) => rows.slice(1))], alignedByName: false };
  }

  const columns: string[] = [];
  const names: string[] = [];
  const position = new Map<string, number>();
  for (const rows of withRows) {
    const head = rows[0]!;
    columnKeys(head).forEach((key, i) => {
      if (position.has(key)) return;
      position.set(key, columns.length);
      columns.push(key);
      names.push(head[i]!.trim());
    });
  }

  const out: Row[] = [names];
  for (const rows of withRows) {
    const map = columnKeys(rows[0]!).map((key) => position.get(key)!);
    for (const row of rows.slice(1)) {
      const aligned: Row = new Array<string>(columns.length).fill('');
      row.forEach((value, i) => {
        // Cells past the end of the header have no name to line up by; keep
        // them at the end rather than drop data.
        if (i < map.length) aligned[map[i]!] = value;
        else aligned.push(value);
      });
      out.push(aligned);
    }
  }
  return { rows: out, alignedByName: true };
}

/** Reads a CSV file's bytes, or says why it can't be used. */
export function readCsv(bytes: Uint8Array): CsvTable | 'empty' | 'not-csv' {
  if (bytes.length === 0) return 'empty';
  if (looksBinary(bytes)) return 'not-csv';
  const text = decodeText(bytes);
  const delimiter = detectDelimiter(text);
  const rows = parseCsv(text, delimiter).filter((row) => row.some((field) => field !== ''));
  return rows.length === 0 ? 'empty' : { rows, delimiter };
}
