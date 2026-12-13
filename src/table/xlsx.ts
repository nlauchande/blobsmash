/**
 * Just enough of the Excel (.xlsx) format to combine workbooks: read every
 * sheet's cell values, and write them back out as one workbook. An .xlsx file
 * is a zip of XML files; fflate does the zip part, and the XML here is regular
 * enough to read with a few patterns, which keeps this free of a DOM so it can
 * run in a worker.
 *
 * What carries over: values (text, numbers, true/false, errors), dates and
 * times, column widths and merged cells. What doesn't: fonts, colours,
 * borders, number formats other than dates, charts, images and formulas
 * (each formula cell keeps the value Excel last calculated for it).
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';

export type Cell =
  | { row: number; col: number; type: 'n'; value: number; date?: boolean }
  | { row: number; col: number; type: 's' | 'e'; value: string }
  | { row: number; col: number; type: 'b'; value: boolean };

export interface Sheet {
  name: string;
  /** Zero-based positions, in reading order. */
  cells: Cell[];
  /** Merged ranges, such as "A1:C1". */
  merges: string[];
  /** Column widths: [first column, last column, width], one-based like Excel. */
  widths: [number, number, number][];
  hidden?: boolean;
}

export type ExcelProblem = 'empty' | 'not-excel' | 'unsupported-excel';

// ── Small XML helpers ───────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
  });
}

export function escapeXml(text: string): string {
  return (
    text
      // Characters XML 1.0 can't hold at all.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    // Drop namespace prefixes, but keep the relationship id recognisable as r:id.
    const name = /^\w+:id$/.test(match[1]!) ? 'r:id' : match[1]!.replace(/^\w+:/, '');
    out[name] = unescapeXml(match[2] ?? match[3] ?? '');
  }
  return out;
}

/** Elements named `name`, in any namespace prefix: their attributes and inner XML. */
function* elements(xml: string, name: string): Generator<{ attrs: Record<string, string>; body: string }> {
  const pattern = new RegExp(`<(?:\\w+:)?${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g');
  for (const match of xml.matchAll(pattern)) yield { attrs: attributes(match[1]!), body: match[2] ?? '' };
}

/** The text of every <t> inside, as in shared strings and inline strings (not phonetic hints). */
function textOf(xml: string): string {
  const withoutHints = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
  let text = '';
  for (const { body } of elements(withoutHints, 't')) text += unescapeXml(body);
  return text;
}

// ── Cell references ─────────────────────────────────────────────────────────

export function columnName(col: number): string {
  let name = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function parseRef(ref: string): { row: number; col: number } | undefined {
  const match = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(ref);
  if (!match) return undefined;
  let col = 0;
  for (const char of match[1]!.toUpperCase()) col = col * 26 + (char.charCodeAt(0) - 64);
  return { row: Number(match[2]) - 1, col: col - 1 };
}

// ── Dates ───────────────────────────────────────────────────────────────────

// Excel's built-in number formats that show a date or time.
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

export function isDateFormat(code: string): boolean {
  const bare = code
    .replace(/"[^"]*"/g, '') // quoted text
    .replace(/\\./g, '') // escaped characters
    .replace(/\[(?![hms]+\])[^\]]*\]/gi, '') // colours and conditions, but not [h] elapsed time
    .split(';')[0]!;
  return /[dmyhs]/i.test(bare) && !/^general$/i.test(bare.trim());
}

const DAY_MS = 86_400_000;
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

/** An ISO date, as some apps store with t="d", as an Excel serial number. */
function isoToSerial(iso: string): number | undefined {
  const time = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(iso) || !iso.includes('T') ? iso : `${iso}Z`);
  return Number.isNaN(time) ? undefined : (time - EXCEL_EPOCH) / DAY_MS;
}

// ── Reading ─────────────────────────────────────────────────────────────────

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;
// An OLE container: either the old binary .xls format or a password-protected workbook.
const isOle = (bytes: Uint8Array) =>
  bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;

/** Resolve a relationship target against the folder of the part that points to it. */
function resolvePart(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const piece of target.split('/')) {
    if (piece === '..') parts.pop();
    else if (piece !== '.') parts.push(piece);
  }
  return parts.join('/');
}

interface Relationship {
  id: string;
  type: string;
  target: string;
}

function relationships(files: Record<string, Uint8Array>, part: string): Relationship[] {
  const slash = part.lastIndexOf('/');
  const xml = files[`${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`];
  if (!xml) return [];
  return [...elements(strFromU8(xml), 'Relationship')]
    .filter(({ attrs }) => attrs.Id && attrs.Target && attrs.TargetMode !== 'External')
    .map(({ attrs }) => ({ id: attrs.Id!, type: attrs.Type ?? '', target: resolvePart(part, attrs.Target!) }));
}

function readSheet(xml: string, name: string, strings: string[], dateStyles: Set<number>): Sheet {
  const cells: Cell[] = [];
  const data = /<(?:\w+:)?sheetData\b[^>]*>([\s\S]*?)<\/(?:\w+:)?sheetData>/.exec(xml)?.[1] ?? '';
  let rowIndex = -1;
  for (const row of elements(data, 'row')) {
    rowIndex = row.attrs.r ? Number(row.attrs.r) - 1 : rowIndex + 1;
    let colIndex = -1;
    for (const { attrs, body } of elements(row.body, 'c')) {
      const at = attrs.r ? parseRef(attrs.r) : undefined;
      colIndex = at ? at.col : colIndex + 1;
      const position = { row: at ? at.row : rowIndex, col: colIndex };
      const raw = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1];
      const value = raw === undefined ? undefined : unescapeXml(raw);
      switch (attrs.t) {
        case 's': {
          const text = strings[Number(value)];
          if (text !== undefined && text !== '') cells.push({ ...position, type: 's', value: text });
          break;
        }
        case 'inlineStr': {
          const text = textOf(body);
          if (text !== '') cells.push({ ...position, type: 's', value: text });
          break;
        }
        case 'str':
          if (value) cells.push({ ...position, type: 's', value });
          break;
        case 'b':
          if (value !== undefined) cells.push({ ...position, type: 'b', value: value === '1' || value === 'true' });
          break;
        case 'e':
          if (value) cells.push({ ...position, type: 'e', value });
          break;
        case 'd': {
          const serial = value ? isoToSerial(value) : undefined;
          if (serial !== undefined) cells.push({ ...position, type: 'n', value: serial, date: true });
          break;
        }
        default: {
          const number = value === undefined || value.trim() === '' ? NaN : Number(value);
          if (!Number.isFinite(number)) break;
          const date = dateStyles.has(Number(attrs.s ?? 0)) || undefined;
          cells.push({ ...position, type: 'n', value: number, ...(date && { date }) });
        }
      }
    }
  }

  const merges = [...elements(xml, 'mergeCell')].map(({ attrs }) => attrs.ref).filter((ref): ref is string => Boolean(ref));
  const widths: Sheet['widths'] = [];
  for (const { attrs } of elements(xml, 'col')) {
    const width = Number(attrs.width);
    if (attrs.min && attrs.max && Number.isFinite(width) && width > 0) widths.push([Number(attrs.min), Number(attrs.max), width]);
  }
  return { name, cells, merges, widths };
}

/** Which cell styles (by index) show their number as a date or time. */
function dateStyleIndexes(stylesXml: string | undefined): Set<number> {
  const dates = new Set<number>();
  if (!stylesXml) return dates;
  const custom = new Map<number, string>();
  for (const { attrs } of elements(stylesXml, 'numFmt')) custom.set(Number(attrs.numFmtId), attrs.formatCode ?? '');
  const cellXfs = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(stylesXml)?.[1] ?? '';
  let index = 0;
  for (const { attrs } of elements(cellXfs, 'xf')) {
    const id = Number(attrs.numFmtId ?? 0);
    const code = custom.get(id);
    if (code !== undefined ? isDateFormat(code) : BUILTIN_DATE_FORMATS.has(id)) dates.add(index);
    index++;
  }
  return dates;
}

/** Reads every sheet of an .xlsx or .xlsm workbook, or says why it can't. */
export function readWorkbook(bytes: Uint8Array): Sheet[] | ExcelProblem {
  if (bytes.length === 0) return 'empty';
  if (isOle(bytes)) return 'unsupported-excel';
  if (!isZip(bytes)) return 'not-excel';

  let files: Record<string, Uint8Array>;
  try {
    // Only the parts that hold values; skip images, charts and the rest.
    files = unzipSync(bytes, {
      filter: ({ name }) => /^(xl\/|_rels\/|\[Content_Types\]\.xml$)/.test(name) && /\.(xml|rels)$/.test(name),
    });
  } catch {
    return 'not-excel';
  }

  const officeDocument = relationships(files, '').find(({ type }) => type.endsWith('/officeDocument'));
  const workbookPath = officeDocument?.target ?? 'xl/workbook.xml';
  const workbookXml = files[workbookPath];
  if (!workbookXml) return 'not-excel';

  const rels = relationships(files, workbookPath);
  const findPart = (kind: string) => rels.find(({ type }) => type.endsWith(`/${kind}`))?.target;
  const sheetPaths = new Map(rels.map(({ id, target }) => [id, target]));

  const sharedPath = findPart('sharedStrings') ?? 'xl/sharedStrings.xml';
  const strings = files[sharedPath] ? [...elements(strFromU8(files[sharedPath]), 'si')].map(({ body }) => textOf(body)) : [];
  const stylesPath = findPart('styles') ?? 'xl/styles.xml';
  const dateStyles = dateStyleIndexes(files[stylesPath] ? strFromU8(files[stylesPath]) : undefined);

  const sheets: Sheet[] = [];
  const sheetsXml = /<(?:\w+:)?sheets\b[^>]*>([\s\S]*?)<\/(?:\w+:)?sheets>/.exec(strFromU8(workbookXml))?.[1] ?? '';
  for (const { attrs } of elements(sheetsXml, 'sheet')) {
    const path = sheetPaths.get(attrs['r:id'] ?? '');
    const xml = path ? files[path] : undefined;
    if (!xml) continue; // a chart sheet or dialog sheet: nothing to copy
    const sheet = readSheet(strFromU8(xml), attrs.name ?? `Sheet${sheets.length + 1}`, strings, dateStyles);
    if (attrs.state === 'hidden' || attrs.state === 'veryHidden') sheet.hidden = true;
    sheets.push(sheet);
  }
  return sheets.length === 0 ? 'not-excel' : sheets;
}

/** How many rows a sheet uses (the last row with a value). */
export const rowsUsed = (sheet: Sheet) => sheet.cells.reduce((max, cell) => Math.max(max, cell.row + 1), 0);

// ── Writing ─────────────────────────────────────────────────────────────────

/** Excel's rules for sheet names: 31 characters, a few characters banned, unique ignoring case. */
export function sheetNamer(): (wanted: string) => string {
  const taken = new Set<string>();
  return (wanted) => {
    const base =
      wanted
        .replace(/[[\]:*?/\\]/g, ' ')
        .replace(/^'+|'+$/g, '')
        .replace(/\s+/g, ' ')
        .trim() || 'Sheet';
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : ` (${n})`;
      const name = base.slice(0, 31 - suffix.length).trimEnd() + suffix;
      const key = name.toLowerCase();
      if (taken.has(key) || key === 'history') continue;
      taken.add(key);
      return name;
    }
  };
}

const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

// Style 0 is plain; 1–3 show dates, date-times and times (built-in formats
// that Excel shows in the reader's own locale).
const DATE_STYLE = 1;
const DATETIME_STYLE = 2;
const TIME_STYLE = 3;
const STYLES = `${xmlHeader}<styleSheet xmlns="${MAIN_NS}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="21" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function dateStyle(serial: number): number {
  const whole = Math.floor(serial);
  if (serial === whole) return DATE_STYLE;
  return whole === 0 ? TIME_STYLE : DATETIME_STYLE;
}

function sheetXml(sheet: Sheet, stringIndex: (text: string) => number): string {
  const sorted = [...sheet.cells].sort((a, b) => a.row - b.row || a.col - b.col);
  let rows = '';
  let current = -1;
  for (const cell of sorted) {
    if (cell.row !== current) {
      if (current >= 0) rows += '</row>';
      current = cell.row;
      rows += `<row r="${cell.row + 1}">`;
    }
    const ref = `${columnName(cell.col)}${cell.row + 1}`;
    if (cell.type === 'n') {
      rows += `<c r="${ref}"${cell.date ? ` s="${dateStyle(cell.value)}"` : ''}><v>${cell.value}</v></c>`;
    } else if (cell.type === 'b') {
      rows += `<c r="${ref}" t="b"><v>${cell.value ? 1 : 0}</v></c>`;
    } else if (cell.type === 'e') {
      rows += `<c r="${ref}" t="e"><v>${escapeXml(cell.value)}</v></c>`;
    } else {
      rows += `<c r="${ref}" t="s"><v>${stringIndex(cell.value)}</v></c>`;
    }
  }
  if (current >= 0) rows += '</row>';

  const cols = sheet.widths.length
    ? `<cols>${sheet.widths.map(([min, max, width]) => `<col min="${min}" max="${max}" width="${width}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const merges = sheet.merges.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((ref) => `<mergeCell ref="${escapeXml(ref)}"/>`).join('')}</mergeCells>`
    : '';
  return `${xmlHeader}<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">${cols}<sheetData>${rows}</sheetData>${merges}</worksheet>`;
}

/** Writes sheets out as a new .xlsx workbook. Names must already be valid and unique. */
export function writeWorkbook(sheets: Sheet[]): Uint8Array {
  const strings: string[] = [];
  const lookup = new Map<string, number>();
  const stringIndex = (text: string) => {
    let index = lookup.get(text);
    if (index === undefined) {
      index = strings.length;
      strings.push(text);
      lookup.set(text, index);
    }
    return index;
  };

  // A workbook needs at least one visible sheet, shown first.
  const firstVisible = Math.max(0, sheets.findIndex((sheet) => !sheet.hidden));
  const files: Zippable = {};
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet, stringIndex));
  });

  const sheetEntries = sheets
    .map((sheet, i) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${i + 1}"${sheet.hidden && i !== firstVisible ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`)
    .join('');
  files['xl/workbook.xml'] = strToU8(
    `${xmlHeader}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><bookViews><workbookView activeTab="${firstVisible}"/></bookViews><sheets>${sheetEntries}</sheets></workbook>`,
  );

  const n = sheets.length;
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `${xmlHeader}<Relationships xmlns="${PKG_REL_NS}">${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('')}<Relationship Id="rId${n + 1}" Type="${REL_NS}/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="${REL_NS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  );
  files['xl/styles.xml'] = strToU8(STYLES);
  files['xl/sharedStrings.xml'] = strToU8(
    `${xmlHeader}<sst xmlns="${MAIN_NS}" count="${strings.length}" uniqueCount="${strings.length}">${strings
      .map((text) => `<si><t${/^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : ''}>${escapeXml(text)}</t></si>`)
      .join('')}</sst>`,
  );
  files['_rels/.rels'] = strToU8(
    `${xmlHeader}<Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files['[Content_Types].xml'] = strToU8(
    `${xmlHeader}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  );

  // `[Content_Types].xml` must be first in the zip for some readers.
  const ordered: Zippable = { '[Content_Types].xml': files['[Content_Types].xml']! };
  for (const [path, data] of Object.entries(files)) if (path !== '[Content_Types].xml') ordered[path] = data;
  return zipSync(ordered, { level: 6 });
}

// ── CSV as a sheet ──────────────────────────────────────────────────────────

// Plain numbers become numbers, so sums work; anything that would change by
// being read as a number (leading zeros, long IDs, "1,000") stays as text.
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function rowsToSheet(name: string, rows: string[][]): Sheet {
  const cells: Cell[] = [];
  rows.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value === '') return;
      const digits = value.replace(/^-|\.|[eE].*$/g, '').length;
      if (NUMBER.test(value) && digits <= 15) cells.push({ row: r, col: c, type: 'n', value: Number(value) });
      else cells.push({ row: r, col: c, type: 's', value });
    }),
  );
  return { name, cells, merges: [], widths: [] };
}
