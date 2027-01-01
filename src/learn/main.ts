/**
 * Predict a column: DuckDB reads the file, measures its columns and picks the
 * rows; a worker trains a model on them, tests it, and fills in a second file.
 * The page itself only asks and shows. Nothing leaves the browser.
 */
import '../style.css';
import '../filter/filter.css';
import '../match/match.css';
import './learn.css';
import { Engine, OpenError, type Opened, type Rows } from '../filter/engine';
import { formatBytes, plural, toFilename } from '../format';
import { takeFiles } from '../handover';
import { keepForOffline, registerServiceWorker } from '../pwa';
import {
  afterTraining,
  beforeTraining,
  checkFit,
  findColumns,
  missingMessage,
  readingOf,
  reasonToLeaveOut,
  suggestTask,
  verdict,
  whyNotPredict,
  type Answers,
  type Notice,
} from './advise';
import type { Task } from './limits';
import type { ClassificationReport, RegressionReport } from './metrics';
import type { OpenedMessage, Request, Response, TrainedMessage } from './protocol';
import type { Held, Input } from './saved';
import {
  answeredSql,
  answersSql,
  fitSql,
  KIND,
  learnTableSql,
  profileSql,
  profileTableSql,
  resultSql,
  rowsToLearnFrom,
  sliceSql,
  statsFrom,
  type ColumnStats,
  type Used,
} from './sql';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...kids);
  return node;
}

const page = document.querySelector<HTMLElement>('main.lx')!;
const targetSelect = $<HTMLSelectElement>('target');
const trainButton = $<HTMLButtonElement>('train');
const applyStatus = $('apply-status');
const overlay = $('overlay');
const fmt = new Intl.NumberFormat();
const EXCEL_MAX_ROWS = 1_048_575;
const PREVIEW_ROWS = 50;
/** Rows of a second file handed to the worker at a time. */
const SLICE = 200_000;

/** A readable number: 14,719 rather than 14718.9858, 0.292 rather than 0.29241. */
const readable = (value: number) =>
  Math.abs(value) >= 1000 ? Math.round(value).toLocaleString() : value.toLocaleString(undefined, { maximumSignificantDigits: 3 });
const percent = (share: number) => `${(share * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;

const source = new Engine('data');
const second = new Engine('fill');
const guesses = new Engine('guess');

let file: File | undefined;
let opened: Opened | undefined;
let stats: ColumnStats[] = [];
let task: Task = 'classification';
let inputs = new Set<string>();
let suggestedOut = new Map<string, string>();
/** Goes up whenever the file, the column or the settings change, so late answers are dropped. */
let generation = 0;
/** The same, for the notes shown before training, which only depend on what is predicted. */
let checking = 0;
let stopped = true;
/** The trained model lives in this worker; ending the worker cancels or forgets it. */
let worker: Worker | undefined;
let trained: { message: TrainedMessage; target: string; inputs: Used[]; file: string } | undefined;
/** What filling in a file needs to know about the model, trained here or opened from a file. */
let ready: { target: string; inputs: Input[]; /** The answers, for categories. */ labels?: string[] } | undefined;
/** The model as a file, made once it is trained. */
let modelText = '';
let secondFile: File | undefined;

function say(message: string, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('is-error', error);
}

const stem = (name: string) => name.replace(/\.[^.]+$/, '');
const notes = (box: HTMLElement, list: { text: string; kind?: string; button?: HTMLElement }[]) =>
  box.replaceChildren(...list.map((n) => el('p', { className: `lx__note ${n.kind ? `lx__note--${n.kind}` : ''}` }, n.text, ...(n.button ? [el('br'), n.button] : []))));

function fillSheets(field: HTMLElement, select: HTMLSelectElement, { sheets = [], sheet }: Opened) {
  field.hidden = sheets.length < 2;
  select.replaceChildren(...sheets.map((s) => el('option', { value: String(s.index), textContent: s.name, selected: s.index === sheet })));
}

/** Why something failed, in words a person can use. */
function explain(error: unknown, fallback: string): string {
  if (error instanceof OpenError) return error.message;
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
    const usable = read.columns;
    await source.rows(profileTableSql('data', 'learn_profile', usable));
    const [row] = await source.rows(profileSql('learn_profile', usable));
    await source.rows('DROP TABLE learn_profile');
    if (mine !== generation) return;
    [file, opened, stats] = [chosen, read, statsFrom(row!, usable)];
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    $('file-name').textContent = chosen.name;
    $('file-meta').textContent = `${formatBytes(chosen.size)} · ${plural(read.total, 'row')} · ${plural(read.columns.length, 'column')} · read in ${secs} s`;
    fillSheets($('sheet-field'), $<HTMLSelectElement>('sheet'), read);
    targetSelect.replaceChildren(
      el('option', { value: '', textContent: 'Pick a column' }),
      ...stats.map((s) => {
        const no = whyNotPredict(s);
        return el('option', { value: s.name, textContent: no ? `${s.name} (${no})` : s.name, disabled: Boolean(no) });
      }),
    );
    $('drop').hidden = true;
    $('work').hidden = false;
    say(read.note ?? '');
    chooseTarget();
  } catch (error) {
    console.error(error);
    if (mine !== generation) return;
    file = undefined;
    $('drop').hidden = false;
    say(explain(error, `Couldn’t read “${chosen.name}”. Is it a valid file?`), true);
  } finally {
    if (mine === generation) page.classList.remove('is-busy');
  }
}

// ── What to predict, and what to learn from ──────────────────────────────────

const statsOf = (name: string) => stats.find((s) => s.name === name)!;
const taskRadios = () => [...document.querySelectorAll<HTMLInputElement>('input[name="task"]')];

function chooseTarget() {
  forget();
  const target = targetSelect.value;
  for (const id of ['task-box', 'inputs-card', 'go']) $(id).hidden = !target;
  notes($('before'), []);
  if (!target) return;
  const advice = suggestTask(statsOf(target))!;
  task = advice.task;
  for (const radio of taskRadios()) {
    radio.checked = radio.value === task;
    radio.disabled = Boolean(advice.onlyChoice) && radio.value !== task;
  }
  $('task-why').textContent = `Suggested ${task === 'classification' ? 'a category' : 'a number'} because ${advice.why}.${advice.onlyChoice ? ` ${advice.onlyChoice}` : ''}`;
  const others = stats.filter((s) => s.name !== target);
  suggestedOut = new Map(others.flatMap((s) => {
    const reason = reasonToLeaveOut(s, opened!.total);
    return reason ? [[s.name, reason] as const] : [];
  }));
  inputs = new Set(others.map((s) => s.name).filter((name) => !suggestedOut.has(name)));
  renderInputs();
  void refreshBefore();
}

function renderInputs() {
  const box = (name: string) => {
    const input = el('input', { type: 'checkbox', checked: inputs.has(name), disabled: !readingOf(statsOf(name)) });
    input.onchange = () => {
      if (input.checked) inputs.add(name);
      else inputs.delete(name);
      changed();
    };
    return input;
  };
  $('inputs').replaceChildren(
    ...stats
      .filter((s) => s.name !== targetSelect.value && !suggestedOut.has(s.name))
      .map((s) => el('label', { className: 'mx__chip' }, box(s.name), s.name)),
  );
  $('left-out').hidden = suggestedOut.size === 0;
  $('left-out-list').replaceChildren(
    ...[...suggestedOut].map(([name, reason]) => el('li', {}, el('label', {}, box(name), el('span', {}, el('b', { textContent: name }), ` ${reason}`)))),
  );
  noteTrain();
}

/** How many different answers there are, once counted; 1 for a number. */
let answersFound = 1;
const rowsToUse = () => rowsToLearnFrom(inputs.size + 1, answersFound);

function noteTrain() {
  const cap = rowsToUse();
  $('train-note').textContent =
    inputs.size === 0
      ? 'Tick at least one column to learn from.'
      : opened!.total > cap
        ? `Uses ${fmt.format(cap)} of the ${fmt.format(opened!.total)} rows, picked at random, so it fits in this tab.`
        : 'A fifth of the rows is kept aside to test it.';
  trainButton.disabled = stopped || inputs.size === 0;
}

const answer = (): Used => {
  const column = statsOf(targetSelect.value);
  return { column, reading: task === 'classification' ? 'category' : 'number' };
};

async function refreshBefore() {
  const mine = ++checking;
  stopped = true;
  noteTrain();
  try {
    const used = answer();
    const [count] = await source.rows(answeredSql('data', used));
    const common = task === 'classification' ? await source.rows(answersSql('data', used)) : [];
    if (mine !== checking) return;
    answersFound = Math.max(1, common.length);
    const answers: Answers = {
      answered: Number(count!.n),
      rows: Number(count!.total),
      common: common.map((r) => ({ label: String(r.v), count: Number(r.n) })),
    };
    const found = beforeTraining(targetSelect.value, task, answers);
    stopped = found.some((n) => n.stop);
    notes($('before'), found.map((n) => ({ text: n.text, kind: n.stop ? 'stop' : undefined })));
    noteTrain();
  } catch (error) {
    console.error(error);
    if (mine === checking) notes($('before'), [{ text: explain(error, 'That column can’t be predicted.'), kind: 'stop' }]);
  }
}

function changed() {
  forget();
  noteTrain();
}

/** Drops the model and everything shown about it. */
function forget() {
  generation++;
  worker?.terminate();
  worker = undefined;
  trained = undefined;
  ready = undefined;
  modelText = '';
  secondFile = undefined;
  for (const id of ['result', 'keep', 'apply', 'busy', 'filled', 'opened']) $(id).hidden = true;
  for (const id of ['file-card', 'target-card']) $(id).hidden = false;
  if (file && targetSelect.value) $('go').hidden = false;
  notes($('apply-notes'), []);
  sayApply('');
  // A fill that was under way will never hear back from its worker.
  $<HTMLButtonElement>('apply-choose').disabled = false;
}

// ── Training ─────────────────────────────────────────────────────────────────

function progress(done: number, stage: string) {
  const value = Math.round(done * 100);
  $('bar').setAttribute('aria-valuenow', String(value));
  $('bar').querySelector('span')!.style.width = `${value}%`;
  $('stage').textContent = `${stage}…`;
}

class Expected extends Error {}

/** Sends one request and waits for its answer, showing progress on the way. */
function ask(to: Worker, request: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    to.onmessage = ({ data }: MessageEvent<Response>) => {
      if (data.type === 'progress') progress(0.04 + data.done * 0.96, data.stage);
      else if (data.type === 'failed') reject(data.expected ? new Expected(data.message) : new Error(data.message));
      else resolve(data);
    };
    to.onerror = (event) => reject(new Error(event.message || 'The training worker stopped'));
    to.postMessage(request, 'csv' in request ? [request.csv] : 'bytes' in request ? [request.bytes] : []);
  });
}

/** The bytes as a buffer that can be handed to a worker. */
const handOver = (bytes: Uint8Array): ArrayBuffer =>
  (bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer;

async function train() {
  const target = targetSelect.value;
  const name = file!.name;
  forget();
  const mine = ++generation;
  $('go').hidden = true;
  $('busy').hidden = false;
  say('');
  progress(0, 'Picking the rows to learn from');
  const used: Used[] = [
    answer(),
    ...stats.filter((s) => inputs.has(s.name)).map((column) => ({ column, reading: readingOf(column)! })),
  ];
  const trainer = (worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
  try {
    await source.rows(learnTableSql('data', 'learn_rows', used, rowsToUse()));
    const csv = await source.csvOf('learn_rows');
    await source.rows('DROP TABLE learn_rows');
    if (mine !== generation) return;
    const specs = used.map(({ column, reading }) => ({ name: column.name, kind: KIND[reading] }));
    const message = (await ask(trainer, { type: 'train', csv: handOver(csv), specs, target, task })) as TrainedMessage;
    if (mine !== generation) return;
    trained = { message, target, inputs: used.slice(1), file: name };
    const read = used.slice(1).map(({ column, reading }) => ({ name: column.name, reading }));
    ready = { target, inputs: read, labels: message.report.task === 'classification' ? message.labels : undefined };
    const saved = await ask(trainer, { type: 'save', target, inputs: read, trainedOn: today(), file: name });
    if (mine !== generation || saved.type !== 'saved') return;
    modelText = saved.text;
    showHeld(saved.holds);
    showResult();
  } catch (error) {
    if (mine !== generation) return;
    console.error(error);
    say(error instanceof Expected ? error.message : explain(error, `Training didn’t work: ${error instanceof Error ? error.message : error}`), true);
    forget();
  } finally {
    if (mine === generation) $('busy').hidden = true;
  }
}

// ── How good it is ───────────────────────────────────────────────────────────

function showResult() {
  const { message, target } = trained!;
  const { report, importance } = message;
  const words = verdict(report, target, readable);
  $('headline').textContent = words.headline;
  $('compared').textContent = words.compared;
  const dates = trained!.inputs.filter((u) => u.reading === 'date').map((u) => u.column.name);
  notes(
    $('after'),
    afterTraining(message, target, dates).map(({ text, column }) => ({
      text,
      kind: 'warn',
      button: column ? el('button', { type: 'button', className: 'btn btn--small', textContent: `Leave out “${column}” and train again`, onclick: () => leaveOut(column) }) : undefined,
    })),
  );
  const tile = (value: string, label: string, note: string) => el('div', { className: 'mx__group' }, el('b', { textContent: value }), el('span', { textContent: label }), el('small', { textContent: note }));
  if (report.task === 'classification') {
    $('scores').replaceChildren(
      tile(percent(report.accuracy), 'right (accuracy)', `simple guess: ${percent(report.baseline.accuracy)}`),
      tile(`${percent(report.accuracyRange[0])} to ${percent(report.accuracyRange[1])}`, 'likely range', 'on other rows like these'),
      tile(report.f1.toFixed(2), 'F1, all answers equal', `simple guess: ${report.baseline.f1.toFixed(2)}; 1 is perfect`),
    );
    $('detail').replaceChildren(...confusion(report), ...classTable(report));
  } else {
    $('scores').replaceChildren(
      tile(readable(report.mae), 'average miss (MAE)', `simple guess: ${readable(report.baseline.mae)}`),
      tile(`${readable(report.maeRange[0])} to ${readable(report.maeRange[1])}`, 'likely range', 'on other rows like these'),
      tile(report.r2.toFixed(2), 'R², 1 is perfect', 'simple guess: about 0'),
    );
    $('detail').replaceChildren(el('h3', { className: 'lx__h3', textContent: 'Real against guessed' }), scatter(report, target));
  }
  const top = importance[0]?.harm || 1;
  const shown = importance.filter((i) => i.harm / top >= 0.005).slice(0, 10);
  $('matters').replaceChildren(
    ...shown.map((i) =>
      el(
        'li',
        {},
        el('span', { textContent: i.column, title: i.column }),
        el(
          'span',
          { className: 'lx__meter' },
          el('i', { style: `--part: ${i.harm / top}` }),
          el('small', { textContent: report.task === 'classification' ? `right ${percent(i.scrambled)} when scrambled` : `off by ${readable(i.scrambled)} when scrambled` }),
        ),
      ),
    ),
    ...(shown.length < importance.length ? [el('li', { className: 'lx__rest' }, el('small', { className: 'fx__fine', textContent: `${plural(importance.length - shown.length, 'other column')} made little or no difference` }))] : []),
  );
  const answers = report.task === 'classification' ? 'the same mix of answers' : 'the same spread of values';
  $('how').textContent =
    `${fmt.format(message.trainRows)} rows were used to learn and ${fmt.format(report.testRows)}, with ${answers}, were kept aside to test. ` +
    `Two kinds of model were compared using the learning rows only: many small decision trees, and a straight-line model. ` +
    `${message.kind === 'trees' ? `Decision trees did best (${plural(message.rounds ?? 0, 'round')})` : 'The straight-line model did best'}, and that same model fills in your other file. ` +
    `The same file and settings always give the same result.`;
  $('apply-hint').textContent = `It needs the same columns as ${trained!.file}. You get it back with a “predicted ${target}” column added. The answers are guesses, about as good as the test above.`;
  $('result').hidden = false;
  $('keep').hidden = false;
  $('apply').hidden = false;
  $('go').hidden = false;
  $('headline').focus({ preventScroll: true });
  $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function leaveOut(column: string) {
  inputs.delete(column);
  renderInputs();
  void train();
}

const SHOWN_CLASSES = 8;

/** Real answers down the side, guesses across the top. Past eight answers, the rarest are added together. */
function confusion({ confusion: counts, classes }: ClassificationReport): Node[] {
  const order = classes.map((_, i) => i).sort((a, b) => classes[b]!.rows - classes[a]!.rows);
  const kept = (classes.length > SHOWN_CLASSES ? order.slice(0, SHOWN_CLASSES - 1) : order).sort((a, b) => a - b);
  const groups = kept.map((c) => [c]);
  if (kept.length < classes.length) groups.push(order.filter((c) => !kept.includes(c)));
  const name = (g: number[]) => (g.length === 1 ? classes[g[0]!]!.label : `${g.length} others`);
  const rows = groups.map((real, r) => {
    const cells = groups.map((guess) => real.reduce((a, i) => a + guess.reduce((b, j) => b + counts[i]![j]!, 0), 0));
    const total = cells.reduce((a, b) => a + b, 0);
    return el(
      'tr',
      {},
      el('th', { scope: 'row', textContent: name(real), title: name(real) }),
      ...cells.map((n, c) => {
        const exact = r === c && real.length === 1;
        const cell = el('td', { textContent: fmt.format(n), className: exact ? 'is-right' : '', title: `${fmt.format(n)} rows were “${name(real)}” and guessed “${name(groups[c]!)}”` });
        cell.style.setProperty('--share', String(total ? n / total : 0));
        return cell;
      }),
    );
  });
  const table = el(
    'table',
    { className: 'lx__grid' },
    el('thead', {}, el('tr', {}, el('td', { style: 'background: none' }), ...groups.map((g) => el('th', { scope: 'col', textContent: name(g), title: name(g) })))),
    el('tbody', {}, ...rows),
  );
  return [el('h3', { className: 'lx__h3', textContent: 'Where it is right, and what it mixes up' }), el('div', { className: 'lx__grid-wrap' }, table), el('p', { className: 'fx__fine', textContent: 'Down the side: the real answer. Across the top: the guess. Outlined cells are the right guesses.' })];
}

function classTable({ classes }: ClassificationReport): Node[] {
  const table = el(
    'table',
    { className: 'fx__table lx__classes' },
    el('thead', {}, el('tr', {}, ...['Answer', 'Test rows', 'When it says this, it is right', 'Of the real ones, it finds'].map((t) => el('th', { scope: 'col', textContent: t })))),
    el(
      'tbody',
      {},
      ...classes.map((c) =>
        el('tr', {}, ...[c.label, fmt.format(c.rows), c.guessed ? percent(c.rightWhenGuessed) : 'never says it', c.rows ? percent(c.found) : '—'].map((t) => el('td', { textContent: t, title: t }))),
      ),
    ),
  );
  return [el('h3', { className: 'lx__h3', textContent: 'Answer by answer' }), el('div', { className: 'fx__table-wrap' }, table)];
}

function scatter({ sample, testRows }: RegressionReport, target: string): Node {
  const NS = 'http://www.w3.org/2000/svg';
  const make = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const all = sample.flat();
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const [left, top, size] = [14, 8, 300];
  const at = (v: number) => ((v - low) / (high - low || 1)) * size;
  const svg = make('svg', { class: 'lx__scatter', viewBox: '0 0 330 345', role: 'img', 'aria-label': `Real ${target} against the guess for ${sample.length} test rows` });
  svg.append(
    make('line', { class: 'is-axis', x1: left, y1: top + size, x2: left + size, y2: top + size }),
    make('line', { class: 'is-axis', x1: left, y1: top, x2: left, y2: top + size }),
    make('line', { class: 'is-exact', x1: left, y1: top + size, x2: left + size, y2: top }),
    ...sample.map(([real, guess]) => {
      const dot = make('circle', { cx: left + at(real), cy: top + size - at(guess), r: 4 });
      dot.append(make('title', {}, `Real ${readable(real)}, guessed ${readable(guess)}`));
      return dot;
    }),
    make('text', { x: left, y: top + size + 15 }, readable(low)),
    make('text', { x: left + size, y: top + size + 15, 'text-anchor': 'end' }, readable(high)),
    make('text', { x: left + size / 2, y: top + size + 28, 'text-anchor': 'middle' }, `Real ${target}`),
    make('text', { transform: `translate(9 ${top + size / 2}) rotate(-90)`, 'text-anchor': 'middle' }, 'Guessed'),
  );
  const box = el('div', {});
  box.append(svg, el('p', { className: 'fx__fine', textContent: `Each dot is a test row${sample.length < testRows ? ` (${sample.length} of ${fmt.format(testRows)} shown)` : ''}. On the dashed line, the guess was exact.` }));
  return box;
}

// ── Keeping a model, and opening one ─────────────────────────────────────────

/** Much larger than any model made here; nothing bigger is worth reading. */
const MODEL_MAX_BYTES = 50 * 1024 * 1024;
const MODEL_ENDING = '.blobsmash';

/** The date here, as YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function showHeld(holds: Held[]) {
  $('model-holds').textContent =
    `Saves a small file (${formatBytes(new Blob([modelText]).size)}) to open here next time, without training again. It holds no rows. ` +
    `It does hold the column names, the name of your file, and the limits between number ranges, which sit close to real values.${holds.length ? ' It also holds the values below, so share it with care.' : ''}`;
  const count = holds.reduce((n, h) => n + h.values.length, 0);
  $('model-values').hidden = count === 0;
  $('model-values').querySelector('summary')!.textContent = `${plural(count, 'value')} from your data, in ${plural(holds.length, 'column')}`;
  $('model-values-list').replaceChildren(...holds.flatMap((h) => [el('dt', { textContent: h.column }), el('dd', { textContent: h.values.join(', ') })]));
}

async function openModel(chosen: File) {
  forget();
  const mine = generation;
  say(`Opening ${chosen.name}…`);
  const opener = (worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
  try {
    if (chosen.size > MODEL_MAX_BYTES) throw new Expected(`“${chosen.name}” is too large to be a model file.`);
    const bytes = await chosen.arrayBuffer();
    if (mine !== generation) return;
    const message = (await ask(opener, { type: 'open', bytes })) as OpenedMessage;
    if (mine !== generation) return;
    showOpened(message);
    say('');
  } catch (error) {
    if (mine !== generation) return;
    if (!(error instanceof Expected)) console.error(error);
    if (file) forget();
    else startAfresh();
    say(error instanceof Expected ? error.message : explain(error, `Couldn’t open “${chosen.name}”.`), true);
  }
}

function showOpened({ target, inputs: learned, score, labels, trainRows, trainedOn, file: from }: OpenedMessage) {
  ready = { target, inputs: learned, labels: score.task === 'classification' ? labels : undefined };
  const words = verdict(score, target, readable);
  $('opened-what').textContent = `A saved model that predicts “${target}”`;
  $('opened-headline').textContent = words.headline;
  $('opened-compared').textContent = words.compared;
  const day = new Date(`${trainedOn}T00:00`).toLocaleDateString(undefined, { dateStyle: 'long' });
  $('opened-when').textContent = `Trained on ${day} on ${plural(trainRows, 'row')} of ${from}. If things have changed since then, its guesses may be worse than this.`;
  $('apply-hint').textContent = `It needs these columns: ${learned.map((i) => i.name).join(', ')}. You get the file back with a “predicted ${target}” column added. The answers are guesses, about as good as the test above.`;
  for (const id of ['drop', 'file-card', 'target-card', 'inputs-card', 'go']) $(id).hidden = true;
  for (const id of ['work', 'opened', 'apply']) $(id).hidden = false;
  $('opened-headline').focus();
}

/** A model is told apart by its ending; anything else is data. */
const isModel = (chosen: File) => chosen.name.toLowerCase().endsWith(MODEL_ENDING);

/** Leaves an opened model for the first screen. */
function startAfresh() {
  file = undefined;
  targetSelect.value = '';
  forget();
  $('work').hidden = true;
  $('drop').hidden = false;
  say('');
}

// ── Filling in another file ──────────────────────────────────────────────────

function sayApply(message: string, error = false) {
  applyStatus.textContent = message;
  applyStatus.classList.toggle('is-error', error);
}

async function fill(chosen: File, sheet?: number) {
  if (!ready || !worker) return;
  const mine = ++generation;
  const { target, inputs: learned, labels } = ready;
  secondFile = chosen;
  $('filled').hidden = true;
  notes($('apply-notes'), []);
  sayApply(`Reading ${chosen.name}…`);
  const choose = $<HTMLButtonElement>('apply-choose');
  choose.disabled = true;
  try {
    const read = await second.open(chosen, sheet);
    if (mine !== generation) return;
    fillSheets($('apply-sheet-field'), $<HTMLSelectElement>('apply-sheet'), read);
    const { found, missing } = findColumns(learned.map((i) => i.name), read.columns);
    if (missing.length) {
      sayApply(missingMessage(chosen.name, missing), true);
      return;
    }
    const used = found.map((column, i) => ({ column, reading: learned[i]!.reading }));
    const [counts] = await second.rows(fitSql('fill', used));
    const fits = used.map((u, i) => ({ name: u.column.name, reading: u.reading, filled: Number(counts![`filled_${i}`]), read: Number(counts![`read_${i}`]) }));
    const stop = checkFit(fits).find((n) => n.stop);
    if (stop) {
      sayApply(stop.text, true);
      return;
    }
    let done: Response | undefined;
    for (let from = 0; from < read.total; from += SLICE) {
      sayApply(`Guessing… ${fmt.format(from)} of ${fmt.format(read.total)} rows`);
      await second.rows(sliceSql('fill', 'fill_slice', used, SLICE, from));
      const csv = await second.csvOf('fill_slice');
      if (mine !== generation) return;
      done = await ask(worker, { type: 'predict', csv: handOver(csv), last: from + SLICE >= read.total });
      if (mine !== generation) return;
    }
    await second.rows('DROP TABLE IF EXISTS fill_slice');
    if (done?.type !== 'predicted' || done.rows !== read.total) throw new Error('Some rows got no guess');
    await second.rows('DROP VIEW IF EXISTS filled');
    await guesses.open(new File([done.csv], 'guesses.csv'));
    await second.rows(resultSql('fill', 'guess', 'filled', target, labels, read.columns.map((c) => c.name)));
    const unseen = done.unseen;
    notes($('apply-notes'), checkFit(fits.map((f, i) => ({ ...f, unseen: unseen[i] }))).map((n: Notice) => ({ text: n.text })));
    renderTable(await second.previewOf('filled', PREVIEW_ROWS), read.columns.length);
    $('preview-note').textContent = read.total > PREVIEW_ROWS ? `Showing the first ${PREVIEW_ROWS} of ${fmt.format(read.total)} rows. The download has them all.` : '';
    $<HTMLInputElement>('filename').value = `${stem(chosen.name)}-predicted`;
    $<HTMLButtonElement>('dl-xlsx').disabled = read.total > EXCEL_MAX_ROWS;
    sayApply(`Filled in ${plural(read.total, 'row')} of ${chosen.name}.`);
    $('filled').hidden = false;
  } catch (error) {
    if (mine !== generation) return;
    console.error(error);
    sayApply(explain(error, `Couldn’t fill in “${chosen.name}”. Is it a valid file?`), true);
  } finally {
    choose.disabled = false;
  }
}

function renderTable({ header, rows }: Rows, own: number) {
  const mark = (i: number) => (i >= own ? 'is-guess' : '');
  // The guesses come first here, so they are in sight on a phone too; the download keeps them last.
  const order = [...header.keys()].sort((a, b) => Number(b >= own) - Number(a >= own) || a - b);
  $('preview').replaceChildren(
    el('thead', {}, el('tr', {}, ...order.map((i) => el('th', { scope: 'col', textContent: header[i]!, className: mark(i) })))),
    el('tbody', {}, ...rows.map((row) => el('tr', {}, ...order.map((i) => el('td', { textContent: row[i]!, title: row[i]!, className: mark(i) }))))),
  );
}

// ── Downloads ────────────────────────────────────────────────────────────────

function save(bytes: Uint8Array | ArrayBuffer, extension: string, type: string) {
  download(bytes as BlobPart, toFilename($<HTMLInputElement>('filename').value, extension), type);
}

function download(bytes: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function busy(button: HTMLButtonElement, work: () => Promise<void>) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing…';
  try {
    await work();
  } catch (error) {
    console.error(error);
    sayApply(`Download failed: ${error instanceof Error ? error.message : error}`, true);
  } finally {
    button.textContent = before;
    button.disabled = false;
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

$<HTMLButtonElement>('dl-csv').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async () => save(await second.csvOf('filled'), 'csv', 'text/csv'));
$<HTMLButtonElement>('dl-xlsx').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async () => {
    const { header, rows } = await second.previewOf('filled', EXCEL_MAX_ROWS);
    save(await writeXlsx([{ name: 'Predicted', rows: [header, ...rows] }]), 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

// ── Wiring ───────────────────────────────────────────────────────────────────

function wirePicker(button: string, picker: string, then: (chosen: File) => void) {
  const input = $<HTMLInputElement>(picker);
  $(button).onclick = () => input.click();
  input.onchange = () => {
    const chosen = input.files?.[0];
    input.value = '';
    if (chosen) then(chosen);
  };
}
wirePicker('choose', 'picker', (chosen) => void open(chosen));
wirePicker('open-model', 'model-picker', (chosen) => void openModel(chosen));
wirePicker('apply-choose', 'apply-picker', (chosen) => void fill(chosen));
$('learn-instead').onclick = startAfresh;
$('save-model').onclick = () => trained && download(modelText, toFilename(`${trained.target}-model`, MODEL_ENDING.slice(1)), 'application/json');
$('another').onclick = () => $<HTMLInputElement>('picker').click();
$<HTMLSelectElement>('sheet').onchange = (e) => file && void open(file, Number((e.target as HTMLSelectElement).value));
$<HTMLSelectElement>('apply-sheet').onchange = (e) => secondFile && void fill(secondFile, Number((e.target as HTMLSelectElement).value));
targetSelect.onchange = chooseTarget;
for (const radio of taskRadios()) {
  radio.onchange = () => {
    task = radio.value as Task;
    forget();
    void refreshBefore();
  };
}
$('inputs-all').onclick = () => {
  for (const s of stats) if (s.name !== targetSelect.value && !suggestedOut.has(s.name)) inputs.add(s.name);
  renderInputs();
  changed();
};
$('inputs-none').onclick = () => {
  inputs.clear();
  renderInputs();
  changed();
};
trainButton.onclick = () => void train();
$('cancel').onclick = () => {
  forget();
  say('Training cancelled.');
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
  if (files.length !== 1) {
    say('Drop one file at a time.', true);
    return;
  }
  // Once there is a model, a file dropped on its card is the one to fill in.
  if (isModel(files[0]!)) void openModel(files[0]!);
  else if (ready && (e.target as HTMLElement | null)?.closest('#apply')) void fill(files[0]!);
  else void open(files[0]!);
});

registerServiceWorker(() => {});
keepForOffline('./learn.html');
void takeFiles(([first]) => void open(first!), (message) => say(message));
