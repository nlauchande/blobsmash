/**
 * Blobsmash detective: a messy folder goes in; what each file is, how to clean it and how the
 * files join comes out, with the reasons. Files are read in a worker, everything else is SQL in
 * the shared local DuckDB. Nothing leaves the browser.
 */
import '../style.css';
import '../filter/filter.css';
import './detective.css';
import { Engine, OpenError, sourceKind } from '../filter/engine';
import { quoteIdent } from '../filter/query';
import { formatBytes } from '../format';
import { registerServiceWorker } from '../pwa';
import type { Step } from './clean';
import { describeOther, filesFromDrop, filesFromPicker, isSystemFile, type Found } from './files';
import {
  answer, buildJoined, cleanTable, investigateFile, investigateJoins, namedSelect, rawSql, rawTable, recount, shortName, startFile,
  type FileCase, type JoinCase, type JoinedStep, type Sql,
} from './investigate';
import { KIND_LABEL } from './kinds';
import type { WorkerRequest, WorkerResponse } from './read-worker';
import { reportHtml, visible } from './report';
import { aboutFile, aboutJoin, aboutJoined, count, readNotes, stepCount } from './words';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...kids);
  return node;
}

const page = document.querySelector<HTMLElement>('main.dx')!;
const status = $('status');
const PREVIEW_ROWS = 8;

const engine = new Engine('inbox');
const sql: Sql = (query) => engine.rows(query);

/** Where a table came from, so it can be read again with other settings. */
interface Source {
  file: File;
  excel: boolean;
  sheet?: number;
  preamble: string[];
  /** The lines above the table are being kept, so the first of them is the header. */
  keepPreamble: boolean;
}

let files: FileCase[] = [];
const sources = new Map<number, Source>();
let others: { path: string; why: string }[] = [];
let joins: JoinCase[] = [];
let joined: { steps: JoinedStep[]; rows: number } | undefined;
let start: number | undefined;
let nextFile = 1;

/**
 * Every file goes through DuckDB under the same name, and DuckDB 1.5 keeps the last file's bytes for
 * a name: a second Parquet file was read with the first one's footer. So that cache is turned off,
 * which needs an open connection, hence the tiny table.
 */
let started: Promise<unknown> | undefined;
const ready = () => (started ??= engine.open(new File(['a\n1\n'], 'inbox.csv')).then(() => sql('SET enable_external_file_cache = false')).catch((error) => {
  started = undefined;
  throw error;
}));

function say(message: string, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

/** One thing at a time: DuckDB is one worker, and each step builds on the tables of the last. */
let queue: Promise<void> = Promise.resolve();
function enqueue(label: string, work: () => Promise<void>): Promise<void> {
  queue = queue.then(async () => {
    page.classList.add('is-busy');
    page.setAttribute('aria-busy', 'true');
    say(label);
    try {
      await work();
      say('');
    } catch (error) {
      console.error(error);
      say(plainError(error), true);
    } finally {
      page.classList.remove('is-busy');
      page.removeAttribute('aria-busy');
    }
  });
  return queue;
}

function plainError(error: unknown): string {
  if (!navigator.onLine && error instanceof OpenError) return 'The detective needs to be online once to load its query engine. After that it works offline.';
  if (error instanceof OpenError) return error.message;
  const text = error instanceof Error ? error.message : String(error);
  if (/out of memory/i.test(text)) return 'This is too much for one tab: the browser gives it about 3 GB of memory. Try fewer or smaller files.';
  return 'Something went wrong with that step. Your files are untouched; the details are in the browser’s console.';
}

function ask(request: WorkerRequest): Promise<WorkerResponse> {
  const worker = new Worker(new URL('./read-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<WorkerResponse>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data as WorkerResponse);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

// ── Files names, unique among those read ────────────────────────────────────

/** The shortest name that still tells files apart: "orders", or "2024/orders" when there are two. */
function short(path: string): string {
  const name = shortName(path);
  return files.some((f) => f.path !== path && shortName(f.path) === name) ? path.replace(/\.[a-z]+$/i, '') : name;
}

// ── Reading ──────────────────────────────────────────────────────────────────

async function readOne(found: Found): Promise<void> {
  const { path, file } = found;
  const kind = sourceKind(file.name);
  if (!kind) {
    others.push({ path, why: describeOther(path) });
    return;
  }
  if (kind === 'json' || kind === 'parquet') {
    // These carry their own types and column names, so DuckDB reads them directly.
    if (file.size === 0) throw new OpenError('This file is empty.');
    await ready();
    const opened = await engine.open(file);
    const n = nextFile++;
    await sql(rawSql(n, 'inbox', { typed: opened.columns }));
    sources.set(n, { file, excel: false, preamble: [], keepPreamble: false });
    files.push(await investigateFile(sql, n, path, opened.columns.map((c) => c.name), opened.note ? [`${opened.note}.`] : []));
    return;
  }
  const excel = kind === 'excel';
  const answered = await ask({ type: 'read', file, excel });
  if (!answered.ok) throw new OpenError(answered.problem);
  if (!('tables' in answered)) return;
  await ready();
  for (const problem of answered.problems) others.push({ path, why: problem });
  for (const { table, sheet } of answered.tables) {
    const n = nextFile++;
    sources.set(n, { file, excel, sheet: sheet?.index, preamble: table.preamble, keepPreamble: false });
    await engine.open(new File([table.csv], 'inbox.csv'));
    await sql(rawSql(n, 'inbox', { wrapped: table.names.length }));
    files.push(await investigateFile(sql, n, answered.tables.length > 1 ? `${path} › ${sheet!.name}` : path, table.names, readNotes(table)));
  }
}

/** Every file added so far, by the name it goes by here. */
const taken = new Map<string, File>();
const sameFile = (a: File, b: File) => a.size === b.size && a.lastModified === b.lastModified;

async function add(found: Found[]): Promise<void> {
  // Only after whatever is being read now, so the same folder dropped twice is read once.
  await queue;
  const wanted: Found[] = [];
  for (const { path, file } of found) {
    if (isSystemFile(path)) continue;
    // The same file twice is read once; another file of the same name, from another folder, gets a number.
    let name = path;
    for (let k = 2; taken.has(name) && !sameFile(taken.get(name)!, file); k++) name = path.replace(/(\.[^./]*)?$/, ` (${k})$1`);
    if (taken.has(name)) continue;
    taken.set(name, file);
    wanted.push({ path: name, file });
  }
  if (!wanted.length) {
    say(found.length ? 'Those files are already here.' : 'That folder has no files in it.');
    return;
  }
  await enqueue('Opening the folder…', async () => {
    reading = true;
    for (const [i, f] of wanted.entries()) {
      say(`Looking at ${f.path} (${i + 1} of ${wanted.length})…`);
      try {
        await readOne(f);
      } catch (error) {
        // One bad file never blocks the rest.
        console.error(f.path, error);
        others.push({ path: f.path, why: error instanceof OpenError ? plainError(error) : /out of memory/i.test(String(error)) ? 'Too big for this tab’s memory.' : 'It could not be read. It may be damaged, or not what its name says.' });
      }
      if (!files.some((x) => x.n === nextFile - 1)) await sql(`DROP TABLE IF EXISTS ${rawTable(nextFile - 1)}; DROP TABLE IF EXISTS ${cleanTable(nextFile - 1)}`).catch(() => []);
      await sql('DROP TABLE IF EXISTS inbox').catch(() => sql('DROP VIEW IF EXISTS inbox')).catch(() => []);
      render();
    }
    reading = false;
    await rejoin();
    render();
  });
}

async function rejoin(): Promise<void> {
  if (files.length > 1) say('Looking for how the files join…');
  joins = files.length > 1 ? await investigateJoins(sql, files, joins) : [];
  await rebuildJoined();
}

async function rebuildJoined(): Promise<void> {
  if (!joins.some((j) => j.answer === 'yes')) {
    joined = undefined;
    start = undefined;
    return;
  }
  const inPlay = joins.filter((j) => j.answer === 'yes').flatMap((j) => [j.a.file, j.b.file]);
  if (start === undefined || !inPlay.includes(start)) start = startFile(joins, files);
  joined = await buildJoined(sql, files, joins, start!);
}

// ── Drawing ──────────────────────────────────────────────────────────────────

const steps = (f: FileCase) => f.steps.filter((s) => s.touched > 0);
const openQuestions = (f: FileCase) => f.questions.filter((q) => q.answer === undefined && f.steps.find((s) => s.id === q.stepId)?.on);
/** File cards the person opened or closed. The rest open by themselves when there are few, or when they hold a question. */
const opened = new Map<number, boolean>();
/** A folder is being read; cards stay shut meanwhile so the page doesn't jump about. */
let reading = false;

function render(): void {
  $('found').hidden = !files.length && !others.length;
  $('drop').classList.toggle('drop--compact', files.length > 0);
  $('drop-title').textContent = files.length ? 'Add more' : 'Drop a folder here';
  renderSummary();
  $('files-title').hidden = !files.length;
  $('files').replaceChildren(...files.map(fileCard));
  renderJoins();
  void renderJoined();
  $('others-section').hidden = !others.length;
  $('others').replaceChildren(...others.map((o) => el('li', {}, el('b', { textContent: o.path }), el('span', { textContent: o.why }))));
  for (const id of ['dl-all', 'dl-report']) $<HTMLButtonElement>(id).disabled = !files.length;
}

function renderSummary(): void {
  const cells = files.flatMap((f) => f.steps).filter((s) => s.on && !s.lossy && s.column !== undefined).reduce((n, s) => n + s.touched, 0);
  const questions = files.reduce((n, f) => n + openQuestions(f).length, 0);
  const lines: (string | undefined)[] = [
    `${count(files.length, 'table')}${others.length ? `, and ${count(others.length, 'other file')} I left alone` : ''}.`,
    cells ? `I made ${count(cells, 'small change that loses', 'small changes that lose')} nothing. Each step has a switch, so you can undo it.` : files.length ? 'Nothing needed tidying by default.' : undefined,
    questions ? `${count(questions, 'question')} only you can answer; look for the marked files.` : undefined,
    joins.length ? `${count(joins.length, 'way', 'ways')} to join them, below. Nothing is joined until you accept.` : files.length > 1 && !reading ? 'I found no columns that join them.' : undefined,
  ];
  const about = files.map((f) => el('li', {}, el('b', { textContent: short(f.path) }), ` ${f.guess.subject ? `${f.guess.sure ? 'looks like' : 'might be'} ${f.guess.subject}` : 'is something I can’t place'}, ${count(f.rowsNow, 'row')}`));
  $('summary').replaceChildren(el('p', { textContent: lines.filter(Boolean).join(' ') }), el('ul', { className: 'dx__about' }, ...about));
}

function table(header: string[], rows: string[][], changed?: boolean[][]): HTMLTableElement {
  return fill(el('table', { className: 'fx__table' }), header, rows, changed);
}
function fill(node: HTMLTableElement, header: string[], rows: string[][], changed?: boolean[][]): HTMLTableElement {
  node.replaceChildren(
    el('thead', {}, el('tr', {}, ...header.map((h) => el('th', { textContent: h, scope: 'col' })))),
    el('tbody', {}, ...rows.map((row, i) => el('tr', {}, ...row.map((v, j) => el('td', { textContent: v, title: v, className: changed?.[i]?.[j] ? 'is-changed' : '' }))))),
  );
  return node;
}

function fileCard(f: FileCase): HTMLElement {
  const source = sources.get(f.n)!;
  const asking = openQuestions(f).length;
  const done = steps(f).filter((s) => s.on).length;
  const card = el('details', { className: 'fx__card dx__file', open: opened.get(f.n) ?? (!reading && (files.length <= 2 || asking > 0)) });
  card.dataset.file = f.path;
  card.addEventListener('toggle', () => card.open && void preview(f, card));
  const badges = el('span', { className: 'dx__badges' });
  if (asking) badges.append(el('span', { className: 'dx__badge dx__badge--ask', textContent: count(asking, 'question') }));
  if (done) badges.append(el('span', { className: 'dx__badge', textContent: `${count(done, 'step')} done` }));
  card.append(
    el('summary', { onclick: () => opened.set(f.n, !card.open) },
      el('span', { className: 'dx__head' },
        el('span', { className: 'fx__name', textContent: f.path }),
        el('span', { className: 'fx__meta', textContent: `${f.guess.subject ? `${f.guess.sure ? 'Looks like' : 'Might be'} ${f.guess.subject}` : 'Not sure what this is'} · ${count(f.rowsNow, 'row')} · ${count(f.columns.length, 'column')} · ${formatBytes(source.file.size)}` }),
      ),
      badges),
    el('p', { className: 'dx__say', textContent: aboutFile(f) }),
  );
  if (f.notes.length) card.append(el('ul', { className: 'dx__notes fx__fine' }, ...f.notes.map((n) => el('li', { textContent: n }))));

  for (const q of f.questions) {
    const s = f.steps.find((x) => x.id === q.stepId);
    if (!s) continue;
    const box = el('fieldset', { className: 'dx__question' }, el('legend', { textContent: q.text }), el('p', { className: 'fx__fine', textContent: q.detail }));
    for (const o of q.options) {
      const input = el('input', { type: 'radio', name: `q-${f.n}-${q.id}`, value: o.value, checked: q.answer === o.value });
      input.onchange = () => void change(f, () => answer(f, q.id, o.value));
      box.append(el('label', { className: 'mx__chip' }, input, o.label));
    }
    card.append(box);
  }

  card.append(el('h3', { textContent: 'Cleaning' }));
  const items: HTMLElement[] = [];
  if (source.preamble.length) items.push(preambleItem(f, source));
  items.push(...steps(f).map((s) => stepItem(f, s)));
  card.append(items.length ? el('ul', { className: 'dx__steps' }, ...items) : el('p', { className: 'fx__fine', textContent: asking ? 'Waiting for your answer above.' : 'Nothing to clean here.' }));

  card.append(
    el('h3', { textContent: 'Columns' }),
    el('ul', { className: 'dx__columns' }, ...f.columns.map((c) => {
      const li = el('li', {}, el('b', { textContent: c.name }), el('span', { className: 'dx__kind', textContent: KIND_LABEL[c.kind] }), el('small', { textContent: c.why }));
      li.dataset.kind = c.kind;
      return li;
    })),
    el('h3', { textContent: 'First rows, cleaned' }),
    el('div', { className: 'fx__table-wrap', id: `preview-${f.n}` }),
    el('p', { className: 'fx__fine fx__preview-note', textContent: 'Shaded cells were changed.' }),
    el('p', { className: 'dx__row' }, el('button', { type: 'button', className: 'btn btn--small', textContent: 'Download cleaned CSV', onclick: (e: Event) => void download(e, async () => save(await cleanedCsv(f), `${fileName(f)}-cleaned.csv`, 'text/csv')) })),
  );
  if (card.open) void preview(f, card);
  return card;
}

const fileName = (f: FileCase) => short(f.path).replace(/ › /g, '-').replace(/[\u0000-\u001f<>:"\\|?*]/g, '').replace(/\//g, '-') || 'file';

function toggle(checked: boolean, label: string, onchange: (on: boolean) => void): HTMLInputElement {
  const input = el('input', { type: 'checkbox', className: 'dx__switch', checked, ariaLabel: label });
  input.setAttribute('role', 'switch');
  input.onchange = () => onchange(input.checked);
  return input;
}

function stepItem(f: FileCase, s: Step): HTMLElement {
  const li = el('li', { className: s.on ? 'is-on' : '' },
    el('label', {},
      toggle(s.on, s.title, (on) => void change(f, () => (s.on = on))),
      el('span', {}, el('b', { textContent: s.title }), ' ', el('span', { className: 'dx__count', textContent: stepCount(s) }), s.lossy ? el('span', { className: 'dx__badge dx__badge--loss', textContent: 'loses something' }) : ''),
    ),
    el('p', { className: 'fx__fine', textContent: s.why }),
    el('ul', { className: 'dx__examples' }, ...s.examples.map((e) => el('li', {}, el('code', { textContent: visible(e.before) }), ' → ', el('code', { textContent: e.after })))),
  );
  li.dataset.step = s.id;
  return li;
}

function preambleItem(f: FileCase, source: Source): HTMLElement {
  const title = `Skip ${count(source.preamble.length, 'line')} above the table`;
  const li = el('li', { className: source.keepPreamble ? '' : 'is-on' },
    el('label', {}, toggle(!source.keepPreamble, title, (on) => void rereadWith(f, source, !on)), el('span', {}, el('b', { textContent: title }))),
    el('p', { className: 'fx__fine', textContent: 'The column names start further down, so these lines are not part of the table.' }),
    el('ul', { className: 'dx__examples' }, ...source.preamble.slice(0, 4).map((line) => el('li', {}, el('code', { textContent: line })))),
  );
  li.dataset.step = 'preamble';
  return li;
}

async function preview(f: FileCase, card: HTMLElement): Promise<void> {
  const box = card.querySelector(`#preview-${f.n}`)!;
  if (box.childElementCount) return;
  const cols = f.columns.map((_, j) => `n.c${j} AS c${j}, (n.c${j} IS DISTINCT FROM o.c${j}) AS d${j}`).join(', ');
  const rows = await sql(`SELECT ${cols} FROM (SELECT * FROM ${cleanTable(f.n)} ORDER BY r LIMIT ${PREVIEW_ROWS}) n JOIN ${rawTable(f.n)} o ON n.r = o.r ORDER BY n.r`).catch(() => []);
  box.replaceChildren(table(f.columns.map((c) => c.name), rows.map((r) => f.columns.map((_, j) => String(r[`c${j}`] ?? ''))), rows.map((r) => f.columns.map((_, j) => Boolean(r[`d${j}`])))));
}

/** A switch or an answer: recount this file, then the joins that use it. */
const change = (f: FileCase, edit: () => void) =>
  enqueue(`Updating ${short(f.path)}…`, async () => {
    opened.set(f.n, true);
    edit();
    await recount(sql, f);
    await rejoin();
    renderKeepingFocus();
  });

const rereadWith = (f: FileCase, source: Source, keep: boolean) =>
  enqueue(`Reading ${short(f.path)} again…`, async () => {
    const answered = await ask({ type: 'read', file: source.file, excel: source.excel, sheet: source.sheet, keepPreamble: keep });
    if (!answered.ok) throw new OpenError(answered.problem);
    if (!('tables' in answered)) return;
    const { table: read } = answered.tables[0]!;
    source.keepPreamble = keep;
    await engine.open(new File([read.csv], 'inbox.csv'));
    await sql(rawSql(f.n, 'inbox', { wrapped: read.names.length }));
    files[files.indexOf(f)] = await investigateFile(sql, f.n, f.path, read.names, readNotes(read));
    await rejoin();
    renderKeepingFocus();
  });

/** Redrawing replaces the control that was just used; give focus back to its successor. */
function renderKeepingFocus(): void {
  const at = document.activeElement as HTMLInputElement | null;
  const card = at?.closest<HTMLElement>('[data-file], [data-join]');
  const where = card?.dataset.file !== undefined ? `[data-file="${CSS.escape(card.dataset.file)}"]` : card?.dataset.join !== undefined ? `[data-join="${CSS.escape(card.dataset.join)}"]` : undefined;
  const step = at?.closest<HTMLElement>('[data-step]')?.dataset.step;
  const inside = step !== undefined ? `[data-step="${CSS.escape(step)}"] input` : at?.name ? `input[name="${CSS.escape(at.name)}"][value="${CSS.escape(at.value)}"]` : at?.dataset.answer ? `[data-answer="${at.dataset.answer}"]` : undefined;
  render();
  if (where && inside) document.querySelector<HTMLElement>(`${where} ${inside}`)?.focus({ preventScroll: true });
}

function renderJoins(): void {
  $('joins-section').hidden = files.length < 2;
  $('joins-note').textContent = joins.length
    ? 'Judged by the values the files share, not only by names. Accept the ones that make sense.'
    : reading ? '' : 'No columns share enough values to join these files. That can be right: not every folder fits together.';
  $('joins').replaceChildren(...joins.map((j) => {
    const text = aboutJoin(j, files, short);
    const button = (value: 'yes' | 'no', label: string) => {
      const b = el('button', { type: 'button', className: `btn btn--small${j.answer === value ? ' is-chosen' : ''}`, textContent: label, onclick: () => void decide(j, value) });
      b.setAttribute('aria-pressed', String(j.answer === value));
      b.dataset.answer = value;
      return b;
    };
    const card = el('article', { className: `fx__card dx__join${j.answer === 'no' ? ' is-no' : ''}` },
      el('div', { className: 'dx__join-head' }, el('h3', { textContent: text.title }), el('span', { className: 'dx__badge', textContent: j.strength === 'worth a look' ? 'Worth a look' : j.strength === 'strong' ? 'Strong' : 'Likely' })),
      el('p', { textContent: text.why }),
      el('ul', { className: 'dx__facts' }, ...text.facts.map((x) => el('li', { textContent: x }))),
      el('p', { className: 'dx__row' }, button('yes', j.answer === 'yes' ? 'Accepted' : 'Accept'), button('no', j.answer === 'no' ? 'Rejected' : 'Reject')),
    );
    card.dataset.join = j.id;
    return card;
  }));
}

const decide = (j: JoinCase, value: 'yes' | 'no') =>
  enqueue('Joining…', async () => {
    j.answer = j.answer === value ? undefined : value;
    await rebuildJoined();
    renderKeepingFocus();
  });

const JOINED_OUT = 'joined_out';

async function renderJoined(): Promise<void> {
  $('joined-section').hidden = !joined;
  if (!joined) return;
  const inPlay = new Set(joins.filter((j) => j.answer === 'yes').flatMap((j) => [j.a.file, j.b.file]));
  $<HTMLSelectElement>('start').replaceChildren(...files.filter((f) => inPlay.has(f.n)).map((f) => el('option', { value: String(f.n), textContent: short(f.path), selected: f.n === start })));
  $('joined-note').textContent = aboutJoined(joined.steps, joined.rows, files, short);
  const { header, rows } = await engine.previewOf('(SELECT * EXCLUDE (__r) FROM joined ORDER BY __r)', PREVIEW_ROWS).catch(() => ({ header: [], rows: [] }));
  fill($<HTMLTableElement>('joined-preview'), header, rows);
}

$<HTMLSelectElement>('start').onchange = (e) => {
  const n = Number((e.target as HTMLSelectElement).value);
  void enqueue('Joining…', async () => {
    start = n;
    joined = await buildJoined(sql, files, joins, n);
    render();
  });
};

// ── Downloads ────────────────────────────────────────────────────────────────

function save(bytes: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function download(e: Event, work: () => Promise<void>) {
  const button = e.currentTarget as HTMLButtonElement;
  const before = button.textContent;
  button.disabled = true;
  await enqueue('Preparing the download…', work);
  button.textContent = before;
  button.disabled = false;
}

async function cleanedCsv(f: FileCase): Promise<Uint8Array<ArrayBuffer>> {
  await sql(`CREATE OR REPLACE TEMP VIEW cleaned_out AS ${namedSelect(f)} ORDER BY r`);
  return (await engine.csvOf('cleaned_out')) as Uint8Array<ArrayBuffer>;
}

async function joinedCsv(): Promise<Uint8Array<ArrayBuffer>> {
  await sql(`CREATE OR REPLACE TEMP VIEW ${JOINED_OUT} AS SELECT * EXCLUDE (${quoteIdent('__r')}) FROM joined ORDER BY __r`);
  return (await engine.csvOf(JOINED_OUT)) as Uint8Array<ArrayBuffer>;
}

const report = () =>
  reportHtml({
    when: new Date().toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' }),
    files, others, joins, joined, short,
    skipped: new Map([...sources].filter(([, s]) => s.preamble.length && !s.keepPreamble).map(([n, s]) => [n, s.preamble])),
  });

$('dl-joined').onclick = (e) => void download(e, async () => save(await joinedCsv(), 'joined.csv', 'text/csv'));
$('dl-report').onclick = (e) => void download(e, async () => save(report(), 'detective-report.html', 'text/html'));
$('dl-all').onclick = (e) =>
  void download(e, async () => {
    const text = new TextEncoder();
    const out: { name: string; bytes: Uint8Array }[] = [{ name: 'detective-report.html', bytes: text.encode(report()) }];
    for (const f of files) {
      let name = `cleaned/${fileName(f)}.csv`;
      for (let k = 2; out.some((o) => o.name === name); k++) name = `cleaned/${fileName(f)} (${k}).csv`;
      out.push({ name, bytes: await cleanedCsv(f) });
    }
    if (joined) out.push({ name: 'joined.csv', bytes: await joinedCsv() });
    const zipped = await ask({ type: 'zip', files: out });
    if (!zipped.ok || !('zip' in zipped)) throw new Error('zip failed');
    save(zipped.zip as Uint8Array<ArrayBuffer>, 'detective.zip', 'application/zip');
  });

// ── Wiring ───────────────────────────────────────────────────────────────────

for (const [button, picker] of [['choose-folder', 'folder-picker'], ['choose-files', 'file-picker']] as const) {
  const input = $<HTMLInputElement>(picker);
  $(button).onclick = () => input.click();
  input.onchange = () => {
    const found = filesFromPicker(input.files);
    input.value = '';
    if (found.length) void add(found);
  };
}

const overlay = $('overlay');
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
  void filesFromDrop(e.dataTransfer!).then(add);
});

registerServiceWorker(() => {});
