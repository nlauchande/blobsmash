/**
 * Find odd rows: open a file, and the rows that don't fit the rest come first,
 * each with a reason. DuckDB reads the file; the finding happens in a worker.
 */
import '../style.css';
import '../filter/filter.css';
import '../match/match.css';
import '../learn/learn.css';
import './odd.css';
import { Engine, OpenError, type Opened } from '../filter/engine';
import { formatBytes, plural, toFilename } from '../format';
import { takeFiles } from '../handover';
import { readingOf, reasonToLeaveOut } from '../learn/advise';
import { profileSql, profileTableSql, sliceSql, statsFrom, type ColumnStats, type Used } from '../learn/sql';
import { keepForOffline, registerServiceWorker } from '../pwa';
import type { FoundMessage, Request, Response } from './protocol';
import { listedSql, markedSql } from './sql';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const page = document.querySelector<HTMLElement>('main.ox')!;
const overlay = $('overlay');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...kids);
  return node;
}

const fmt = new Intl.NumberFormat();
const EXCEL_MAX_ROWS = 1_048_575;
const SHOWN = 100;
/** Rows handed to the worker at a time. */
const SLICE = 200_000;

const source = new Engine('data');
const marks = new Engine('marks');

let file: File | undefined;
let opened: Opened | undefined;
let stats: ColumnStats[] = [];
let inputs = new Set<string>();
let suggestedOut = new Map<string, string>();
/** Goes up whenever the file or the columns change, so late answers are dropped. */
let generation = 0;
let worker: Worker | undefined;
/** How many rows are listed, for the downloads. */
let listed = 0;

function say(message: string, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('is-error', error);
}

class Expected extends Error {}

/** Why something failed, in words a person can use. */
function explain(error: unknown, fallback: string): string {
  if (error instanceof OpenError || error instanceof Expected) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  return /out of memory|allocation/i.test(message) ? 'This needs more memory than the browser gives one tab. Try fewer columns or a smaller file.' : fallback;
}

// ── The file ─────────────────────────────────────────────────────────────────

async function open(chosen: File, sheet?: number) {
  forget();
  const mine = ++generation;
  say(`Reading ${chosen.name}…`);
  page.classList.add('is-busy');
  $('work').hidden = true;
  try {
    const started = performance.now();
    const read = await source.open(chosen, sheet);
    await source.rows(profileTableSql('data', 'odd_profile', read.columns));
    const [row] = await source.rows(profileSql('odd_profile', read.columns));
    await source.rows('DROP TABLE odd_profile');
    if (mine !== generation) return;
    [file, opened, stats] = [chosen, read, statsFrom(row!, read.columns)];
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    $('file-name').textContent = chosen.name;
    $('file-meta').textContent = `${formatBytes(chosen.size)} · ${plural(read.total, 'row')} · ${plural(read.columns.length, 'column')} · read in ${secs} s`;
    const sheets = read.sheets ?? [];
    $('sheet-field').hidden = sheets.length < 2;
    $('sheet').replaceChildren(...sheets.map((s) => el('option', { value: String(s.index), textContent: s.name, selected: s.index === read.sheet })));
    suggestedOut = new Map(stats.flatMap((s) => {
      const reason = reasonToLeaveOut(s, read.total);
      return reason ? [[s.name, reason] as const] : [];
    }));
    inputs = new Set(stats.map((s) => s.name).filter((name) => !suggestedOut.has(name)));
    renderInputs();
    $('drop').hidden = true;
    $('work').hidden = false;
    say(read.note ?? '');
  } catch (error) {
    if (mine !== generation) return;
    console.error(error);
    file = undefined;
    $('drop').hidden = false;
    say(explain(error, `Couldn’t read “${chosen.name}”. Is it a valid file?`), true);
    return;
  } finally {
    if (mine === generation) page.classList.remove('is-busy');
  }
  // Nothing to set up, so the search starts by itself.
  void find();
}

// ── Which columns count ──────────────────────────────────────────────────────

function renderInputs() {
  const box = (s: ColumnStats) => {
    const input = el('input', { type: 'checkbox', checked: inputs.has(s.name), disabled: !readingOf(s) });
    input.onchange = () => {
      if (input.checked) inputs.add(s.name);
      else inputs.delete(s.name);
      forget();
    };
    return input;
  };
  $('inputs').replaceChildren(...stats.filter((s) => !suggestedOut.has(s.name)).map((s) => el('label', { className: 'mx__chip' }, box(s), s.name)));
  $('left-out').hidden = suggestedOut.size === 0;
  $('left-out-list').replaceChildren(
    ...stats.filter((s) => suggestedOut.has(s.name)).map((s) => el('li', {}, el('label', {}, box(s), el('span', {}, el('b', { textContent: s.name }), ` ${suggestedOut.get(s.name)}`)))),
  );
}

/** Drops the result and stops any search. */
function forget() {
  generation++;
  worker?.terminate();
  worker = undefined;
  for (const id of ['result', 'busy']) $(id).hidden = true;
  $('go').hidden = false;
  sayDownload('');
}

// ── Finding ──────────────────────────────────────────────────────────────────

function progress(done: number, stage: string) {
  const value = Math.round(done * 100);
  $('bar').setAttribute('aria-valuenow', String(value));
  $('bar').querySelector('span')!.style.width = `${value}%`;
  $('stage').textContent = `${stage}…`;
}

/** Sends one request and waits for its answer, showing progress on the way. */
function ask(to: Worker, request: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    to.onmessage = ({ data }: MessageEvent<Response>) => {
      if (data.type === 'progress') progress(0.1 + data.done * 0.9, data.stage);
      else if (data.type === 'failed') reject(data.expected ? new Expected(data.message) : new Error(data.message));
      else resolve(data);
    };
    to.onerror = (event) => reject(new Error(event.message || 'The worker stopped'));
    to.postMessage(request, [request.csv]);
  });
}

async function find() {
  forget();
  const mine = generation;
  const { total, columns } = opened!;
  const used: Used[] = stats.filter((s) => inputs.has(s.name)).map((column) => ({ column, reading: readingOf(column)! }));
  $('go').hidden = true;
  $('busy').hidden = false;
  say(opened!.note ?? '');
  progress(0, 'Reading the rows');
  const finder = (worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
  try {
    if (used.length < 2) throw new Expected('It takes at least two columns, so one can be checked against the other. Tick another one.');
    const specs = used.map(({ column, reading }) => ({ name: column.name, reading }));
    let answer: Response | undefined;
    for (let from = 0; from < total; from += SLICE) {
      await source.rows(sliceSql('data', 'odd_slice', used, SLICE, from));
      const csv = await source.csvOf('odd_slice');
      if (mine !== generation) return;
      const bytes = (csv.byteLength === csv.buffer.byteLength ? csv.buffer : csv.slice().buffer) as ArrayBuffer;
      progress((0.1 * from) / total, 'Reading the rows');
      answer = await ask(finder, { csv: bytes, specs, last: from + SLICE >= total });
      if (mine !== generation) return;
    }
    await source.rows('DROP TABLE IF EXISTS odd_slice');
    if (answer?.type !== 'found' || answer.rows !== total) throw new Error('Some rows were not checked');
    progress(1, 'Putting the rows in order');
    const names = columns.map((c) => c.name);
    await source.rows('DROP VIEW IF EXISTS odd_all');
    await marks.open(new File([answer.csv], 'marks.csv'));
    await source.rows(markedSql('data', 'marks', 'odd_all', names));
    await source.rows(listedSql('odd_all', 'odd_listed', names, answer.listed));
    const top = await source.previewOf('odd_listed', SHOWN);
    if (mine !== generation) return;
    finder.terminate();
    worker = undefined;
    show(answer, top.rows, names);
  } catch (error) {
    if (mine !== generation) return;
    if (!(error instanceof Expected)) console.error(error);
    forget();
    say(explain(error, `That didn’t work: ${error instanceof Error ? error.message : error}`), true);
  }
}

// ── What was found ───────────────────────────────────────────────────────────

function show(found: FoundMessage, rows: string[][], names: string[]) {
  const { standOut, reasons, judged, learned } = found;
  listed = found.listed;
  const total = fmt.format(found.rows);
  $('headline').textContent = standOut ? `${fmt.format(standOut)} of ${total} rows ${standOut === 1 ? 'stands' : 'stand'} out` : 'No row stands out';
  const shown = Math.min(SHOWN, found.rows);
  $('compared').textContent = standOut
    ? `They are worth a look. That doesn’t make them wrong: you know better why a row differs. ${standOut < shown ? `The table goes on to the ${shown} oddest.` : standOut > shown ? `The table shows the ${shown} oddest; the download has all ${fmt.format(standOut)}.` : ''}`
    : `Every file has an oddest row, so the ${shown} oddest are below, but none is far from the rest.`;

  const at = new Map(names.map((name, i) => [name, i]));
  $('preview').replaceChildren(
    el('thead', {}, el('tr', {}, ...['', 'Why', ...names].map((name) => el('th', { scope: 'col', textContent: name })))),
    el(
      'tbody',
      {},
      ...rows.map((row, i) => {
        const { column, why } = reasons[i]!;
        const odd = at.get(column);
        const quoted = `“${column}”`;
        const reason = el('td', { className: 'ox__why' });
        if (odd === undefined) reason.textContent = why;
        else {
          const leave = el('button', { type: 'button', textContent: quoted, title: `Leave out ${quoted} and check again` });
          leave.setAttribute('aria-label', `Leave out ${quoted} and check again`);
          leave.onclick = () => leaveOut(column);
          reason.append(leave, why.slice(quoted.length));
        }
        return el(
          'tr',
          { className: i < standOut ? 'is-odd' : '' },
          el('th', { scope: 'row', textContent: String(i + 1) }),
          reason,
          ...names.map((_, c) => el('td', { textContent: row[c]!, title: row[c]!, className: c === odd ? 'ox__cell' : '' })),
        );
      }),
    ),
  );
  const clues = [...inputs].filter((name) => !judged.includes(name));
  $('how').textContent =
    `Each of these columns was guessed from the others, and a row is as odd as its worst miss: ${judged.join(', ')}. ` +
    `${clues.length ? `These only helped with the guessing: ${clues.join(', ')}. ` : ''}` +
    `${learned < found.rows ? `What is usual was learned from ${fmt.format(learned)} rows picked at random, and all ${total} rows were checked. ` : ''}` +
    `No row was checked by something that had learned from it. The same file and columns always give the same list.`;
  $('dl-listed').textContent = `These ${fmt.format(listed)} rows`;
  $('dl-all').textContent = `All ${total} rows`;
  $<HTMLInputElement>('filename').value = `${file!.name.replace(/\.[^.]+$/, '')}-odd`;
  noteRows();
  $('busy').hidden = true;
  $('result').hidden = false;
  $('headline').focus({ preventScroll: true });
  $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function leaveOut(column: string) {
  inputs.delete(column);
  renderInputs();
  void find();
}

// ── Downloads ────────────────────────────────────────────────────────────────

const wholeFile = () => $<HTMLInputElement>('which-all').checked;

function noteRows() {
  $<HTMLButtonElement>('dl-xlsx').disabled = (wholeFile() ? opened!.total : listed) > EXCEL_MAX_ROWS;
}

function sayDownload(message: string) {
  $('download-status').textContent = message;
  $('download-status').classList.toggle('is-error', Boolean(message));
}

function save(bytes: Uint8Array | ArrayBuffer, extension: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  el('a', { href: url, download: toFilename($<HTMLInputElement>('filename').value, extension) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function busy(button: HTMLButtonElement, work: (table: string) => Promise<void>) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing…';
  sayDownload('');
  try {
    await work(wholeFile() ? 'odd_all' : 'odd_listed');
  } catch (error) {
    console.error(error);
    sayDownload(`Download failed: ${explain(error, error instanceof Error ? error.message : String(error))}`);
  } finally {
    button.textContent = before;
    button.disabled = false;
    noteRows();
  }
}

function writeXlsx(sheets: { name: string; rows: string[][] }[]): Promise<ArrayBuffer> {
  const writer = new Worker(new URL('../match/excel-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ArrayBuffer>((resolve, reject) => {
    writer.onmessage = ({ data }) => resolve(data);
    writer.onerror = (event) => reject(new Error(event.message));
    writer.postMessage(sheets);
  }).finally(() => writer.terminate());
}

$<HTMLButtonElement>('dl-csv').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, async (table) => save(await source.csvOf(table), 'csv', 'text/csv'));
$<HTMLButtonElement>('dl-xlsx').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async (table) => {
    const { header, rows } = await source.previewOf(table, EXCEL_MAX_ROWS);
    save(await writeXlsx([{ name: 'Odd rows', rows: [header, ...rows] }]), 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
for (const id of ['which-listed', 'which-all']) $(id).onchange = noteRows;

// ── Wiring ───────────────────────────────────────────────────────────────────

const picker = $<HTMLInputElement>('picker');
$('choose').onclick = () => picker.click();
$('another').onclick = () => picker.click();
picker.onchange = () => {
  const chosen = picker.files?.[0];
  picker.value = '';
  if (chosen) void open(chosen);
};
$<HTMLSelectElement>('sheet').onchange = (e) => file && void open(file, Number((e.target as HTMLSelectElement).value));
$('find').onclick = () => void find();
$('cancel').onclick = () => {
  forget();
  say('Stopped.');
};
$('actions').onsubmit = (e) => e.preventDefault();

let dragDepth = 0;
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  overlay.hidden = false;
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) overlay.hidden = true;
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  overlay.hidden = true;
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length === 1) void open(files[0]!);
  else say('Drop one file at a time.', true);
});

registerServiceWorker(() => {});
keepForOffline('./odd.html');
void takeFiles(([first]) => void open(first!), (message) => say(message));
