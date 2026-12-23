// Readers for what the site downloads. None of them is the site's own code, so a bug there can't hide here.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { ROOT } from './site.mjs';

/** A CSV file as rows of text. */
export function readCsv(path, delimiter = ',') {
  const text = readFileSync(path, 'utf8').replace(/^\ufeff/, '');
  const rows = [];
  let row = [];
  const field = new RegExp(`(?:"((?:[^"]|"")*)"|([^${delimiter}\\r\\n]*))(${delimiter}|\\r?\\n|$)`, 'gy');
  while (field.lastIndex < text.length) {
    const [, quoted, plain, end] = field.exec(text);
    row.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end !== delimiter) {
      rows.push(row);
      row = [];
    }
  }
  return rows;
}

export const readJsonLines = (path) => readFileSync(path, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));

const unescape = (s) =>
  s.replace(/&(lt|gt|quot|apos|amp|#x?[\da-f]+);/gi, (_, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e],
  );
const texts = (xml) => [...xml.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unescape(m[1] ?? '')).join('');
const column = (ref) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** A workbook as [{ name, rows }], numbers as numbers and everything else as text. */
export function readXlsx(path) {
  const parts = unzipSync(readFileSync(path));
  const xml = (name) => (parts[name] ? strFromU8(parts[name]) : '');
  const shared = [...xml('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const targets = Object.fromEntries(
    [...xml('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [/Id="([^"]*)"/.exec(tag)[1], /Target="([^"]*)"/.exec(tag)[1]]),
  );
  return [...xml('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => {
    const target = targets[/r:id="([^"]*)"/.exec(tag)[1]].replace(/^\/?(xl\/)?/, 'xl/');
    const rows = [];
    for (const [, attributes, inner = ''] of xml(target).matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)(\d+)"/.exec(attributes);
      const type = /\bt="(\w+)"/.exec(attributes)?.[1];
      const value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const cell = type === 's' ? shared[Number(value)] : type === 'inlineStr' ? texts(inner) : type === 'str' ? unescape(value ?? '') : value === undefined ? undefined : Number(value);
      if (cell !== undefined) (rows[Number(ref[2]) - 1] ??= [])[column(ref[1])] = cell;
    }
    return { name: unescape(/name="([^"]*)"/.exec(tag)[1]), rows: Array.from(rows, (r) => Array.from(r ?? [], (c) => c ?? '')) };
  });
}

/** A PDF's pages: the text on each, its size in points, and how many images it draws. */
export async function readPdf(path) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = join(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'), '..');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), standardFontDataUrl: join(root, 'standard_fonts/'), wasmUrl: join(root, 'wasm/'), verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const { fnArray } = await page.getOperatorList();
    const images = fnArray.filter((fn) => fn === pdfjs.OPS.paintImageXObject).length;
    pages.push({ text: items.map((i) => i.str).join(''), width: Math.round(width), height: Math.round(height), images });
  }
  await doc.loadingTask.destroy();
  return pages;
}

export const fixturePath = (name) =>
  name.endsWith('.heic') ? join(import.meta.dirname, '..', 'fixtures', name)
  : /\.(jpg|png)$/.test(name) ? join(ROOT, 'tests/acceptance/0002-files-into-one-pdf/fixtures', name)
  : join(ROOT, 'tests/fixtures', name);
