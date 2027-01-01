// The files the checks open, written from one list of rows per table, so the right answer to every
// question is worked out here in plain JavaScript and never by the site or by DuckDB.
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { basename, join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { parquetWriteFile } from 'hyparquet-writer';

export const DATA = process.env.CHECKS_DATA ?? join(import.meta.dirname, '..', '.data');
export const dataPath = (name) => join(DATA, name);

const CITIES = ['Cape Town', 'Maputo', 'São Paulo', '東京', 'Kraków', "L'Aquila", 'Smith, "The" Town'];
const day = (n) => new Date(Date.UTC(2020, 0, 1 + n)).toISOString().slice(0, 10);

/** Row i of the orders table. `note` is missing on every fifth row. */
export const order = (i) => ({
  id: i + 1,
  city: CITIES[(i * 5) % 7],
  amount: ((i * 7919) % 100000) / 100,
  joined: day((i * 13) % 1500),
  active: i % 3 === 0,
  note: i % 5 === 4 ? null : `Note ${i % 97}`,
});
export const COLUMNS = ['id', 'city', 'amount', 'joined', 'active', 'note'];
export const SMALL = Array.from({ length: 700 }, (_, i) => order(i));
export const MEDIUM_ROWS = 1_000_000;

const field = (v) => (v === null || v === undefined ? '' : /[",\r\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
export const toCsv = (rows, columns = Object.keys(rows[0])) =>
  [columns.join(','), ...rows.map((r) => columns.map((c) => field(r[c])).join(','))].join('\n') + '\n';

const TYPE_OF = { id: 'INT32', city: 'STRING', amount: 'DOUBLE', joined: 'DATE', active: 'BOOLEAN', note: 'STRING' };
function writeParquet(path, rows, types) {
  const names = Object.keys(types);
  const leaf = (name) =>
    ({
      INT32: { name, type: 'INT32', repetition_type: 'OPTIONAL' },
      DOUBLE: { name, type: 'DOUBLE', repetition_type: 'OPTIONAL' },
      BOOLEAN: { name, type: 'BOOLEAN', repetition_type: 'OPTIONAL' },
      STRING: { name, type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'OPTIONAL' },
      DATE: { name, type: 'INT32', converted_type: 'DATE', repetition_type: 'OPTIONAL' },
    })[types[name]];
  parquetWriteFile({
    filename: path,
    schema: [{ name: 'root', num_children: names.length }, ...names.map(leaf)],
    columnData: names.map((name) => ({ name, data: rows.map((r) => (types[name] === 'DATE' ? new Date(r[name]) : r[name])) })),
  });
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letter = (i) => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** Bytes of a workbook. Dates are given as { date: 'YYYY-MM-DD' } and saved the way Excel does. */
export function workbook(sheets) {
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font/></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  };
  sheets.forEach((sheet, i) => {
    const rows = sheet.rows.map((row, r) => {
      const cells = row.map((v, c) => {
        const ref = `${letter(c)}${r + 1}`;
        if (v === null || v === undefined) return '';
        if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
        if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
        if (typeof v === 'object') return `<c r="${ref}" s="1"><v>${Date.parse(v.date) / 86_400_000 + 25569}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      });
      return `<row r="${r + 1}">${cells.join('')}</row>`;
    });
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
  });
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
const sheetOf = (rows, columns, dates = []) => [columns, ...rows.map((r) => columns.map((c) => (dates.includes(c) ? { date: r[c] } : r[c])))];

// ── Match: orders look up customers, and a ledger is reconciled with a bank file ────────────────

/** Orders: customer numbers are padded ("0007"); 1 to 60, but only up to 45 exist. */
export const ORDERS = Array.from({ length: 300 }, (_, i) => ({
  order_no: `ORD-${1000 + i}`,
  customer_id: String(1 + ((i * 17) % 60)).padStart(5, '0'),
  total: ((i * 379) % 9000) / 100,
}));
/** Customers 1 to 45 and 61 to 65 (who never ordered), as "7" or " 7 ". */
export const CUSTOMERS = [...Array.from({ length: 45 }, (_, i) => i + 1), 61, 62, 63, 64, 65].map((n) => ({
  id: n % 2 ? `${n}` : ` ${n} `,
  full_name: `Customer ${n}, Ltd`,
  town: CITIES[n % 7],
}));
export const customerOf = (row) => CUSTOMERS.find((c) => Number(c.id) === Number(row.customer_id));

/** Ledger lines 1 to 120. In the bank file: 1 to 5 missing, 6 to 12 with another amount, 13 to 15 two days late, 16 twice, and 121 to 124 extra. */
export const LEDGER = Array.from({ length: 120 }, (_, i) => ({ invoice: `INV-${i + 1}`, amount: 100 + i, date: day(i) }));
export const BANK = [
  ...LEDGER.slice(5).map((r, k) => {
    const n = k + 6;
    return { invoice: ` inv-${n}`, amount: n <= 12 ? r.amount + 5 : r.amount, date: n >= 13 && n <= 15 ? day(n + 1) : r.date };
  }),
  { invoice: 'INV-16', amount: 1, date: day(0) },
  ...[121, 122, 123, 124].map((n) => ({ invoice: `INV-${n}`, amount: 50, date: day(n) })),
];
export const RECONCILED = { agree: 120 - 5 - 7 - 3 - 1, differ: 10, only_a: 5, only_b: 4 };

// ── Combine ─────────────────────────────────────────────────────────────────────────────────────

async function pdf(label, pages) {
  const { PDFDocument, StandardFonts } = await import('@cantoo/pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) doc.addPage([300, 400]).drawText(`${label}${i}`, { x: 20, y: 200, size: 90, font });
  return doc.save();
}

/** Writes every file once. The medium ones take a few seconds. */
export async function writeData() {
  mkdirSync(DATA, { recursive: true });
  // Made once: a browser may refuse a chosen file that was replaced since, even by the same bytes, so a
  // second run must leave a first one's files alone. The stamp changes when this file does.
  const stamp = dataPath(`made-${createHash('sha256').update(readFileSync(import.meta.filename)).digest('hex').slice(0, 12)}`);
  if (existsSync(stamp)) return;
  // Written beside and moved into place, so nothing ever sees half a file.
  const put = (name, bytes) => {
    const partial = dataPath(`${name}.${process.pid}`);
    writeFileSync(partial, bytes);
    renameSync(partial, dataPath(name));
  };
  put('orders.csv', toCsv(SMALL));
  put('orders.json', JSON.stringify(SMALL));
  put('orders.jsonl', SMALL.map((r) => JSON.stringify(r)).join('\n'));
  put('nested.json', JSON.stringify({ page: 1, data: SMALL.slice(0, 50).map((r) => ({ id: r.id, address: { city: r.city, zip: r.id * 10 } })) }));
  put('orders.xlsx', workbook([{ name: 'Orders', rows: sheetOf(SMALL, COLUMNS, ['joined']) }, { name: 'Other', rows: [['x', 'y'], [1, 'one'], [2, 'two']] }]));
  writeParquet(dataPath('orders.parquet'), SMALL, TYPE_OF);
  put('empty.csv', '');
  put('broken.parquet', 'this is not parquet');
  put('broken.xlsx', 'this is not a workbook');

  put('sales.csv', toCsv(ORDERS));
  put('customers.csv', toCsv(CUSTOMERS));
  put('customers.xlsx', workbook([{ name: 'Customers', rows: sheetOf(CUSTOMERS, Object.keys(CUSTOMERS[0])) }]));
  writeParquet(dataPath('customers.parquet'), CUSTOMERS, { id: 'STRING', full_name: 'STRING', town: 'STRING' });
  put('labels.csv', toCsv(SMALL.map((r) => ({ id: r.id * 1000, label: `L${r.id}` }))));
  put('ledger.csv', toCsv(LEDGER));
  put('bank.csv', toCsv(BANK));

  put('a.pdf', await pdf('A', 2));
  put('b.pdf', await pdf('B', 3));
  put('c.pdf', await pdf('C', 1));
  put('north.csv', 'name,qty,note\nAda,1,"x, y"\nBen,2,\n');
  put('south.csv', 'qty,name,region\n3,Çelik,South\n4,"Dee ""D""",South\n');
  put('west.csv', 'name;qty;note\nEva;5;semi\n');
  put('book.xlsx', workbook([{ name: 'First', rows: [['k', 'v'], ['one', 1]] }, { name: 'Second & last', rows: [['when'], [{ date: '2024-02-29' }]] }]));
  put('single.xlsx', workbook([{ name: 'Sheet1', rows: [['only'], [42]] }]));

  if (!existsSync(dataPath('medium.parquet'))) {
    const out = createWriteStream(dataPath('medium.csv'));
    out.write(COLUMNS.join(',') + '\n');
    for (let i = 0; i < MEDIUM_ROWS; i += 10_000) {
      const chunk = Array.from({ length: 10_000 }, (_, k) => order(i + k));
      const text = toCsv(chunk, COLUMNS);
      if (!out.write(text.slice(text.indexOf('\n') + 1))) await once(out, 'drain');
    }
    out.end();
    await once(out, 'finish');
    writeParquet(dataPath('medium.parquet'), Array.from({ length: MEDIUM_ROWS }, (_, i) => order(i)), TYPE_OF);
  }
  put(basename(stamp), '');
}

if (process.argv[1] === import.meta.filename) await writeData();
