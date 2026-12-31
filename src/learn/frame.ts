/**
 * The table a model learns from, one typed array per column. Built from the
 * CSV that DuckDB writes (src/learn/sql.ts casts every column first), so the
 * parser only has to handle that one well-known dialect.
 */

/** `date` columns hold seconds since 1970. */
export type Kind = 'number' | 'date' | 'category';

export interface ColumnSpec {
  name: string;
  kind: Kind;
}

export interface NumberColumn {
  name: string;
  kind: 'number' | 'date';
  /** NaN where the cell is blank. */
  values: Float64Array;
}

export interface CategoryColumn {
  name: string;
  kind: 'category';
  /** Position in `levels`, or -1 where the cell is blank. */
  codes: Int32Array;
  levels: string[];
}

export type FrameColumn = NumberColumn | CategoryColumn;

export interface Frame {
  rows: number;
  columns: FrameColumn[];
}

export function columnNamed(frame: Frame, name: string): FrameColumn {
  const found = frame.columns.find((c) => c.name === name);
  if (!found) throw new Error(`No column named ${name}`);
  return found;
}

/** Only these rows of a column, in this order. */
export function take(column: FrameColumn, rows: Int32Array): FrameColumn {
  if (column.kind === 'category') {
    const codes = new Int32Array(rows.length);
    for (let i = 0; i < rows.length; i++) codes[i] = column.codes[rows[i]!]!;
    return { ...column, codes };
  }
  const values = new Float64Array(rows.length);
  for (let i = 0; i < rows.length; i++) values[i] = column.values[rows[i]!]!;
  return { ...column, values };
}

export const takeRows = (frame: Frame, rows: Int32Array): Frame => ({
  rows: rows.length,
  columns: frame.columns.map((c) => take(c, rows)),
});

const TRUE = ['true', 't', 'yes', 'y'];
const FALSE = ['false', 'f', 'no', 'n'];

/**
 * DuckDB reads a CSV column holding only F, or only yes and no, as true and
 * false. So a second file where every customer is F would hold "false", which
 * the model knows as "F". Finds the one known value that means the same.
 */
export function knownAs(level: string, known: ReadonlySet<string>): string {
  if (known.has(level)) return level;
  const words = [TRUE, FALSE].find((list) => list.includes(level.toLowerCase()));
  const same = words ? [...known].filter((k) => words.includes(k.toLowerCase())) : [];
  return same.length === 1 ? same[0]! : level;
}

const COMMA = 44;
const QUOTE = 34;
const NEWLINE = 10;
const RETURN = 13;

/**
 * Reads a CSV written by DuckDB's COPY (commas, a header line, `"` quoting)
 * whose columns are `specs`, in order. Blank cells are missing values.
 */
export function frameFromCsv(csv: string | Uint8Array, specs: ColumnSpec[]): Frame {
  const text = typeof csv === 'string' ? csv : new TextDecoder().decode(csv);
  const width = specs.length;
  // A quoted cell may hold line breaks, so this is an upper bound on the rows.
  let lines = 0;
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) lines++;
  const capacity = lines + 1;
  const numbers = specs.map((s) => (s.kind === 'category' ? undefined : new Float64Array(capacity).fill(NaN)));
  const codes = specs.map((s) => (s.kind === 'category' ? new Int32Array(capacity).fill(-1) : undefined));
  const lookups = specs.map(() => new Map<string, number>());

  let i = 0;
  let quotedHeader = false;
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) quotedHeader = !quotedHeader;
    else if (c === NEWLINE && !quotedHeader) break;
  }
  i++;

  let row = 0;
  let col = 0;
  while (i < text.length) {
    let cell: string;
    if (text.charCodeAt(i) === QUOTE) {
      let end = i + 1;
      let doubled = false;
      for (;;) {
        end = text.indexOf('"', end);
        if (end === -1) end = text.length;
        if (text.charCodeAt(end + 1) !== QUOTE) break;
        doubled = true;
        end += 2;
      }
      cell = text.slice(i + 1, end);
      if (doubled) cell = cell.replaceAll('""', '"');
      i = end + 1;
    } else {
      let end = i;
      for (; end < text.length; end++) {
        const c = text.charCodeAt(end);
        if (c === COMMA || c === NEWLINE || c === RETURN) break;
      }
      cell = text.slice(i, end);
      i = end;
    }
    if (cell !== '' && col < width) {
      const values = numbers[col];
      if (values) {
        const value = Number(cell);
        values[row] = Number.isFinite(value) ? value : NaN;
      } else {
        const lookup = lookups[col]!;
        let code = lookup.get(cell);
        if (code === undefined) {
          code = lookup.size;
          lookup.set(cell, code);
        }
        codes[col]![row] = code;
      }
    }
    if (text.charCodeAt(i) === COMMA) {
      col++;
      i++;
      // A blank last cell at the very end of the text.
      if (i < text.length) continue;
    }
    if (text.charCodeAt(i) === RETURN) i++;
    if (text.charCodeAt(i) === NEWLINE) i++;
    row++;
    col = 0;
  }

  return {
    rows: row,
    columns: specs.map((spec, c) =>
      spec.kind === 'category'
        ? { name: spec.name, kind: 'category', codes: codes[c]!.slice(0, row), levels: [...lookups[c]!.keys()] }
        : { name: spec.name, kind: spec.kind, values: numbers[c]!.slice(0, row) },
    ),
  };
}
