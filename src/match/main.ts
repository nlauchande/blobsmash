/**
 * Match two files: two files go into one local DuckDB (tables `a` and `b`),
 * which works out the rows that pair up (./pairs.ts), to look things up,
 * compare the two lists, or reconcile them. Whole rows are read back from the
 * files a slice at a time (./result.ts). Nothing leaves the browser.
 */
import '../style.css';
import '../filter/filter.css';
import './match.css';
import { formatBytes, plural, toFilename } from '../format';
import { EngineError } from '../filter/engine-file';
import { Engine, OpenError, sourceKind, type Opened, type Rows } from '../filter/engine';
import { quoteIdent, type Column } from '../filter/query';
import { takeFiles } from '../handover';
import { registerServiceWorker } from '../pwa';
import { offerRetry } from '../ui/retry';
import type { BigExcelRequest } from './big-excel-worker';
import { circles } from './circles';
import { explainGap, type Gap } from './gap';
import type { Match, Sources } from './pairs';
import { MatchResult, StaleResult, TooManyRows, type View } from './result';
import { keySummarySql, type Check, type CheckKind, type DifferGroup, type KeyPair, type Side } from './sql';
import { suggestKeys } from './suggest';

type Goal = 'lookup' | 'compare' | 'reconcile';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...kids);
  return node;
}

const page = document.querySelector<HTMLElement>('main.mx')!;
const status = $('status');
const work = $('work');
const keysList = $('keys');
const checksList = $('checks');
const countEl = $('match-count');
const dupWarn = $('dup-warn');
const cleanBox = $<HTMLInputElement>('clean');
const bringBox = $('bring');
const repeatField = $('repeat-field');
const repeatSelect = $<HTMLSelectElement>('repeat');
const resultBox = $('result');
const answerBox = $('answer');
const circlesBox = $('circles');
const gapBox = $('gap');
const recap = $('recap');
const groupsBox = $('groups');
const previewTable = $<HTMLTableElement>('preview');
const previewNote = $('preview-note');
const filenameInput = $<HTMLInputElement>('filename');
const overlay = $('overlay');
const swapButton = $<HTMLButtonElement>('swap');

const EXCEL_MAX_ROWS = 1_048_575;
const PREVIEW_ROWS = 100;
/** Reports with more rows than this are written to Excel a piece at a time. */
const BIG_REPORT_ROWS = 200_000;
const EXCEL_PIECE = 25_000;
/** A CSV this big says its size on the button first. No CSV under SIZE_FROM_ROWS rows is worth sampling for it. */
const BIG_CSV_BYTES = 1024 ** 3;
const SIZE_FROM_ROWS = 2_000_000;

/**
 * How Parquet files are read here: each column of a block in one go, as every
 * separate read is a slow trip to the browser's file reader, and thousands of
 * small ones took longer than the work itself. Nothing read is kept, as the
 * files can be bigger than the memory there is.
 */
const PARQUET_READS = 'SET prefetch_all_parquet_files = true; SET enable_external_file_cache = false';

const fmt = new Intl.NumberFormat();
const money = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** For values from the files: never hides a small difference by rounding it. */
const exact = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 });

interface Loaded {
  file: File;
  opened: Opened;
}

const engines: Record<Side, Engine> = { a: new Engine('a'), b: new Engine('b') };
const loaded: Partial<Record<Side, Loaded>> = {};
let keys: KeyPair[] = [];
let checks: Check[] = [];
let bring = new Set<string>();
const rowsOf = (side: Side) => loaded[side]?.opened.total ?? 0;
interface Group {
  id: string;
  label: string;
  count: number;
  /** What the group adds to the gap, A minus B. */
  amount?: number;
}
/** The groups of the last result and the one shown. */
let groups: Group[] = [];
let totals: { a: number; b: number; aColumn: string; bColumn: string; gap: Gap } | undefined;
let result: MatchResult | undefined;
/** The last result giving back its memory; files are opened and matches run after that. */
let closing: Promise<unknown> = Promise.resolve();
let shown = '';
let generation = 0;

function say(message: string, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

const goal = (): Goal => (document.querySelector<HTMLInputElement>('input[name="goal"]:checked')?.value as Goal) ?? 'lookup';
const stem = (side: Side) => loaded[side]?.file.name.replace(/\.[^.]+$/, '') ?? side.toUpperCase();
const columnsOf = (side: Side): Column[] => loaded[side]?.opened.columns ?? [];
const familyOf = (side: Side, name: string) => columnsOf(side).find((c) => c.name === name)?.family;
const num = (v: unknown) => Number(v ?? 0);

// ── Opening files ────────────────────────────────────────────────────────────

function slot(side: Side) {
  const root = $(`slot-${side}`);
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  return {
    root,
    picker: $<HTMLInputElement>(`picker-${side}`),
    empty: q('[data-empty]'),
    filled: q('[data-filled]'),
    name: q('[data-name]'),
    meta: q('[data-meta]'),
    sheetField: q('[data-sheet-field]'),
    sheet: q<HTMLSelectElement>('[data-sheet]'),
  };
}

/** Files that couldn't be opened because the engine didn't load, kept for "Try again". */
const failed = new Map<Side, { file: File; sheet?: number; message: string }>();

function showFailed() {
  const [first] = failed.values();
  if (!first) return;
  say(first.message, true);
  offerRetry(status, () => {
    for (const [side, { file, sheet }] of [...failed]) void openSide(side, file, sheet);
  });
}

async function openSide(side: Side, file: File, sheet?: number) {
  if (!sourceKind(file.name)) {
    say(`“${file.name}” isn’t a CSV, Excel, Parquet or JSON file.`, true);
    return;
  }
  const s = slot(side);
  failed.delete(side);
  clearResult();
  say(`Reading ${file.name}…`);
  page.classList.add('is-busy');
  try {
    await closing;
    const opened = await engines[side].open(file, sheet);
    if (opened.kind === 'parquet') await engines[side].rows(PARQUET_READS);
    summaries.clear();
    loaded[side] = { file, opened };
    s.name.textContent = file.name;
    s.meta.textContent = `${formatBytes(file.size)} · ${plural(opened.total, 'row')} · ${plural(opened.columns.length, 'column')}`;
    const sheets = opened.sheets ?? [];
    s.sheetField.hidden = sheets.length < 2;
    s.sheet.replaceChildren(...sheets.map((sh) => el('option', { value: String(sh.index), textContent: sh.name, selected: sh.index === opened.sheet })));
    s.empty.hidden = true;
    s.filled.hidden = false;
    say(opened.note ?? '');
    if (loaded.a && loaded.b) await setUp();
    showFailed();
  } catch (error) {
    console.error(error);
    if (error instanceof EngineError) {
      failed.set(side, { file, sheet, message: error.message });
      return showFailed();
    }
    say(error instanceof OpenError ? error.message : `Couldn’t read “${file.name}”. Is it a valid file?`, true);
  } finally {
    page.classList.remove('is-busy');
  }
}

function swap() {
  const [a, b] = [loaded.a, loaded.b];
  if (!a || !b) return;
  delete loaded.a;
  delete loaded.b;
  void openSide('a', b.file, b.opened.sheet).then(() => openSide('b', a.file, a.opened.sheet));
}

// ── Setting up: keys, columns to bring, checks ──────────────────────────────

async function setUp() {
  const [colsA, colsB] = [columnsOf('a'), columnsOf('b')];
  const note = status.textContent ?? '';
  say('Looking for the column to match on…');
  keys = [(await bestKey(suggestKeys(colsA, colsB))) ?? { a: '', b: '' }];
  bring = new Set(colsB.map((c) => c.name).filter((n) => !keys.some((k) => k.b === n)));
  checks = defaultChecks();
  $('b-name').textContent = loaded.b!.file.name;
  swapButton.hidden = false;
  work.hidden = false;
  filenameInput.value = defaultName();
  say(note);
  renderAll();
}

function defaultChecks(): Check[] {
  const out: Check[] = [];
  for (const kind of ['number', 'date'] as const) {
    const a = columnsOf('a').find((c) => c.family === kind && !keys.some((k) => k.a === c.name));
    const b = columnsOf('b').find((c) => c.family === kind && !keys.some((k) => k.b === c.name));
    if (a && b) out.push({ a: a.name, b: b.name, kind, tolerance: kind === 'number' ? 0.01 : 0 });
  }
  return out;
}

/**
 * Of the likeliest key pairs by name, the one that pairs up the most rows one
 * to one: rows matched on both sides, less rows whose key repeats (a column
 * such as "account" matches everything, but isn't a key).
 */
async function bestKey(candidates: KeyPair[]): Promise<KeyPair | undefined> {
  // Trying each pair on the data costs a full pass over both files. Past a
  // couple of million rows that takes minutes, so the names decide alone.
  if (rowsOf('a') + rowsOf('b') > RANK_LIMIT) return candidates[0];
  let best: { pair: KeyPair; score: number } | undefined;
  for (const pair of candidates.slice(0, 6)) {
    try {
      const s = await summaryOf([pair], true);
      const score = s.a_matched + s.b_matched - s.a_dup_rows - s.b_dup_rows;
      if (score > (best?.score ?? 0)) best = { pair, score };
    } catch {
      // A pair DuckDB can't compare is simply not suggested.
    }
  }
  return best?.pair ?? candidates[0];
}

/** Both files' rows beyond which key suggestions are not tried on the data. */
const RANK_LIMIT = 2_000_000;

type Summary = Record<'a_matched' | 'a_rows' | 'b_matched' | 'b_rows' | 'a_dup_keys' | 'a_dup_rows' | 'b_dup_keys' | 'b_dup_rows', number>;
const summaries = new Map<string, Promise<Summary>>();

/** The key summary of a pair list, worked out once per key choice (switching goals doesn't redo it). */
function summaryOf(ks: KeyPair[], clean: boolean): Promise<Summary> {
  const id = JSON.stringify([ks.map((k) => [k.a, k.b]), clean]);
  let found = summaries.get(id);
  if (!found) {
    found = engines.a.rows(keySummarySql(ks, clean)).then(([r]) =>
      Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, num(v)])) as Summary,
    );
    found.catch(() => summaries.delete(id));
    summaries.set(id, found);
  }
  return found;
}

const defaultName = () =>
  ({ lookup: `${stem('a')}-with-${stem('b')}`, compare: `${stem('a')}-vs-${stem('b')}`, reconcile: `${stem('a')}-reconciliation` })[goal()];

function columnSelect(side: Side, value: string, onChange: (name: string) => void, label: string) {
  const select = el('select', { ariaLabel: label });
  select.append(el('option', { value: '', textContent: 'Pick a column' }));
  for (const c of columnsOf(side)) select.append(el('option', { value: c.name, textContent: `${side.toUpperCase()} · ${c.name}`, selected: c.name === value }));
  select.onchange = () => onChange(select.value);
  return select;
}

function renderKeys() {
  keysList.replaceChildren(
    ...keys.map((k, i) =>
      el(
        'li',
        { className: 'mx__row' },
        columnSelect('a', k.a, (v) => ((k.a = v), changed()), `Key column ${i + 1} in A`),
        el('span', { className: 'mx__eq', textContent: 'is the same as' }),
        columnSelect('b', k.b, (v) => ((k.b = v), changed()), `Key column ${i + 1} in B`),
        keys.length > 1
          ? el('button', { type: 'button', className: 'mx__x', ariaLabel: 'Remove', textContent: '×', onclick: () => (keys.splice(i, 1), changed(true)) })
          : el('span', { className: 'mx__x' }),
      ),
    ),
  );
}

function renderBring() {
  const keyCols = new Set(keys.map((k) => k.b));
  bringBox.replaceChildren(
    ...columnsOf('b')
      .filter((c) => !keyCols.has(c.name))
      .map((c) => {
        const box = el('input', { type: 'checkbox', checked: bring.has(c.name) });
        box.onchange = () => (box.checked ? bring.add(c.name) : bring.delete(c.name), clearResult());
        return el('label', { className: 'mx__chip' }, box, c.name);
      }),
  );
}

const KIND_OF: Record<string, CheckKind> = { number: 'number', date: 'date' };

function renderChecks() {
  checksList.replaceChildren(
    ...checks.map((c, i) => {
      const tol = el('input', { type: 'number', min: '0', step: c.kind === 'date' ? '1' : 'any', value: String(c.tolerance), ariaLabel: 'Allowed difference' });
      tol.oninput = () => ((c.tolerance = Math.max(0, Number(tol.value) || 0)), clearResult());
      const tolGroup =
        c.kind === 'text'
          ? el('span', { className: 'mx__tol mx__unit', textContent: 'exactly' })
          : el(
              'span',
              { className: 'mx__tol' },
              el('span', { className: 'mx__unit', textContent: 'within' }),
              tol,
              ...(c.kind === 'date' ? [el('span', { className: 'mx__unit', textContent: 'days' })] : []),
            );
      const pickA = columnSelect('a', c.a, (v) => {
        c.a = v;
        c.kind = KIND_OF[familyOf('a', v) ?? ''] ?? 'text';
        c.tolerance = c.kind === 'number' ? 0.01 : 0;
        changed(true);
      }, `Check ${i + 1}: column in A`);
      return el(
        'li',
        { className: 'mx__row mx__row--check' },
        pickA,
        el('span', { className: 'mx__eq', textContent: 'agrees with' }),
        columnSelect('b', c.b, (v) => ((c.b = v), changed()), `Check ${i + 1}: column in B`),
        tolGroup,
        el('button', { type: 'button', className: 'mx__x', ariaLabel: 'Remove', textContent: '×', onclick: () => (checks.splice(i, 1), changed(true)) }),
      );
    }),
  );
}

function renderGoal() {
  const g = goal();
  $('lookup-opts').hidden = g !== 'lookup';
  $('reconcile-opts').hidden = g !== 'reconcile';
}

function renderAll() {
  renderGoal();
  renderKeys();
  renderBring();
  renderChecks();
  void refreshCounts();
}

function changed(rerender = false) {
  if (rerender) {
    renderKeys();
    renderChecks();
  }
  renderBring();
  clearResult();
  void refreshCounts();
}

const readyKeys = () => keys.filter((k) => k.a && k.b);

async function refreshCounts() {
  const mine = ++generation;
  const ks = readyKeys();
  dupWarn.hidden = true;
  repeatField.hidden = true;
  if (!ks.length) {
    countEl.textContent = 'Pick a column in each file to match on.';
    return;
  }
  try {
    const clean = cleanBox.checked;
    const pending = summaryOf(ks, clean);
    const slow = setTimeout(() => {
      if (mine !== generation) return;
      countEl.classList.add('is-busy');
      countEl.textContent = `Counting matches across ${fmt.format(rowsOf('a') + rowsOf('b'))} rows…`;
    }, 150);
    const c = await pending.finally(() => clearTimeout(slow));
    if (mine !== generation) return;
    countEl.classList.remove('is-busy');
    const pct = (x: number, of: number) => (of ? ` (${Math.round((100 * x) / of)}%)` : '');
    countEl.replaceChildren(
      el('strong', { textContent: `${fmt.format(c.a_matched)} of ${fmt.format(c.a_rows)}` }),
      ` rows in A${pct(c.a_matched, c.a_rows)} find a match in B`,
      ...(goal() === 'lookup' ? [] : [`; ${fmt.format(c.b_matched)} of ${fmt.format(c.b_rows)} rows in B find one in A`]),
      '.',
    );
    const warn: string[] = [];
    const [ka, ra, kb, rb] = [c.a_dup_keys, c.a_dup_rows, c.b_dup_keys, c.b_dup_rows];
    if (goal() === 'lookup' && kb) {
      warn.push(`${plural(kb, 'key')} ${kb === 1 ? 'appears' : 'appear'} more than once in B (${plural(rb, 'row')}). Rows of A use the first match unless you choose otherwise below.`);
      repeatField.hidden = false;
    }
    if (goal() === 'reconcile' && (ka || kb)) {
      warn.push(`${plural(ka + kb, 'key')} ${ka + kb === 1 ? 'appears' : 'appear'} more than once (${plural(ra, 'row')} in A, ${plural(rb, 'row')} in B). They are listed as “Duplicate keys” and not checked.`);
    }
    dupWarn.textContent = warn.join(' ');
    dupWarn.hidden = !warn.length;
  } catch (error) {
    console.error(error);
    if (mine === generation) {
      countEl.classList.remove('is-busy');
      countEl.textContent = 'Those columns can’t be matched. Try another pair.';
    }
  }
}

// ── Running and showing the result ──────────────────────────────────────────

/** Hides the result and frees its pairs. A download still running stops. */
function clearResult() {
  resultBox.hidden = true;
  groups = [];
  if (result) closing = result.close();
  result = undefined;
  fold(false);
}

/** With a result on the page the setup is one line, until someone asks for it. */
function fold(folded: boolean) {
  page.classList.toggle('is-folded', folded);
  recap.hidden = !folded;
}

function renderRecap() {
  const file = (side: Side) => el('strong', { className: `mx__file mx__file--${side}` }, loaded[side]!.file.name);
  const parts: (Node | string)[] = [file('a'), file('b'), el('span', { textContent: readyKeys().map((k) => `${k.a} = ${k.b}`).join(', ') })];
  if (goal() === 'reconcile' && readyChecks().length) {
    const within = (c: Check) => (c.kind === 'text' ? `${c.a} exactly` : `${c.a} within ${c.tolerance}${c.kind === 'date' ? ' days' : ''}`);
    parts.push(el('span', { textContent: readyChecks().map(within).join(', ') }));
  }
  $('recap-text').replaceChildren(...parts);
}

$('change-setup').onclick = () => {
  fold(false);
  document.querySelector<HTMLInputElement>('input[name="goal"]:checked')?.focus();
};

const readyChecks = () => checks.filter((c) => c.a && c.b);

function chosenMatch(ks: KeyPair[], duplicates: boolean): Match {
  const shared = { keys: ks.map((k) => ({ ...k })), clean: cleanBox.checked, bName: stem('b') };
  if (goal() === 'lookup') return { ...shared, goal: 'lookup', bring: [...bring], repeat: repeatSelect.value === 'repeat' };
  if (goal() === 'compare') return { ...shared, goal: 'compare' };
  return { ...shared, goal: 'reconcile', checks: readyChecks().map((c) => ({ ...c })), duplicates };
}

function sources(): Sources {
  const of = (side: Side) => {
    const columns = columnsOf(side).map((c) => c.name);
    return { ...engines[side].numberedRows(columns), columns };
  };
  return { a: of('a'), b: of('b') };
}

async function run() {
  const ks = readyKeys();
  if (!ks.length || !loaded.a || !loaded.b) {
    say('Pick a column in each file to match on.', true);
    return;
  }
  const button = $<HTMLButtonElement>('run');
  button.disabled = true;
  clearResult();
  say(`Pairing ${fmt.format(rowsOf('a') + rowsOf('b'))} rows…`);
  let mine: MatchResult | undefined;
  try {
    const started = performance.now();
    // Known already in most cases: the count above the button uses it too.
    const counting = summaryOf(ks, cleanBox.checked).catch(() => undefined);
    const chosen = chosenMatch(ks, true);
    mine = result = new MatchResult(engines.a, chosen, sources());
    await closing;
    const sum = await counting;
    if (chosen.goal === 'reconcile') chosen.duplicates = !sum || sum.a_dup_keys + sum.b_dup_keys > 0;
    await mine.build(!sum || (sum.a_dup_keys > 0 && sum.b_dup_keys > 0));
    const ms = Math.round(performance.now() - started);
    await showGroups(mine, sum);
    if (mine.isClosed) return;
    say(`Matched in ${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`}.`);
    filenameInput.value = defaultName();
    renderRecap();
    resultBox.hidden = false;
    fold(true);
    resultBox.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
    void saySize();
  } catch (error) {
    if (mine?.isClosed) {
      // A file or setting changed meanwhile, which has its own message.
      if (/^(Pairing|Adding|Reading the first)/.test(status.textContent ?? '')) say('');
      return;
    }
    if (!(error instanceof TooManyRows)) console.error(error);
    clearResult();
    const message = error instanceof Error ? error.message.split('\n')[0]! : String(error);
    say(
      error instanceof TooManyRows
        ? `That key repeats in both files, so matching on it would give ${fmt.format(error.count)} rows. Pick a column that tells rows apart, or match on two columns.`
        : /out of memory/i.test(message)
          ? `These files are too big to match in this tab: the browser gives it about 3 GB of memory. Try smaller files, or fewer columns.`
          : `That match didn’t work: ${message}`,
      true,
    );
  } finally {
    button.disabled = false;
  }
}

async function showGroups(from: MatchResult, sum?: Summary) {
  const { goal: g } = from.match;
  answerBox.hidden = g === 'lookup';
  gapBox.hidden = true;
  totals = undefined;
  const by = await from.counts(true);
  const total = [...by.values()].reduce((x, y) => x + y, 0);
  if (g === 'lookup') {
    const missing = by.get('missing') ?? 0;
    groups = [
      { id: 'all', label: 'rows kept', count: total },
      { id: 'matched', label: 'matched', count: sum?.a_matched ?? total - missing },
      { id: 'missing', label: 'not found', count: missing },
    ];
  } else if (g === 'compare') {
    groups = [
      { id: 'all', label: 'rows', count: total },
      ...(['both', 'only A', 'only B'] as const).map((v) => ({ id: v, label: v === 'both' ? 'in both' : `${v.replace('only', 'only in')}`, count: by.get(v) ?? 0 })),
    ];
    const at = (id: string, label: string) => ({ count: by.get(id) ?? 0, label });
    circlesBox.replaceChildren(circles({ onlyA: at('only A', 'only in A'), both: [at('both', 'in both')], onlyB: at('only B', 'only in B') }));
  } else {
    const others = readyChecks().filter((c) => c.kind !== 'number');
    const label: Record<string, string> = {
      amount: 'different amount',
      other: others.length && others.every((c) => c.kind === 'date') ? 'different date' : 'other difference',
      only_a: 'only in A',
      only_b: 'only in B',
      duplicate: 'duplicate keys',
      agree: 'agree',
    };
    groups = Object.keys(label)
      .map((id) => ({ id, label: label[id]!, count: by.get(id) ?? 0 }))
      .filter((gr) => gr.count);
    const at = (id: string, text: string) => ({ count: by.get(id) ?? 0, label: text });
    circlesBox.replaceChildren(
      circles({
        onlyA: at('only_a', 'only in A'),
        both: [at('agree', 'agree'), { count: (by.get('amount') ?? 0) + (by.get('other') ?? 0), label: 'differ' }],
        onlyB: at('only_b', 'only in B'),
      }),
    );
    say('Adding up…');
    await showGap(from);
  }
  shown = groups[0]?.id ?? '';
  renderGroups();
  say('Reading the first rows…');
  await showView(from);
}

/** Totals of the first number check, and how much of the gap each group explains. */
async function showGap(from: MatchResult) {
  const check = readyChecks().find((c) => c.kind === 'number');
  if (!check) return;
  const aCol = quoteIdent(check.a);
  const dbl = (c: string) => `coalesce(sum(TRY_CAST(${c} AS DOUBLE)), 0)`;
  const [tot] = await engines.a.rows(`SELECT (SELECT ${dbl(aCol)} FROM a) AS ta, (SELECT ${dbl(quoteIdent(check.b))} FROM b) AS tb`);
  const [inA, inB] = [await from.sums('a', check.a, true), await from.sums('b', check.b, true)];
  const [a, b] = [num(tot!.ta), num(tot!.tb)];
  const parts = Object.fromEntries([...inA].filter(([group]) => group !== 'duplicate').map(([group, sum]) => [group, sum - (inB.get(group) ?? 0)]));
  // A repeated key can pair up more than once, so its part is what the others leave.
  if (groups.some((gr) => gr.id === 'duplicate')) parts.duplicate = a - b - Object.values(parts).reduce((x, y) => x + y, 0);
  for (const gr of groups) gr.amount = parts[gr.id] ?? 0;
  const gap = explainGap({ a, b, parts });
  totals = { a, b, aColumn: check.a, bColumn: check.b, gap };
  const labelOf = (id: string) => groups.find((gr) => gr.id === id)?.label ?? id;
  const signed = (v: number) => money.format(v).replace('-', '−');
  gapBox.replaceChildren(
    ...(gap.lower
      ? [
          el('p', {}, `${gap.lower === 'a' ? 'A is lower than B' : 'B is lower than A'} by`, el('b', { textContent: money.format(gap.amount) })),
          ...(gap.cause ? [el('p', {}, 'Main cause: ', el('strong', { textContent: causeOf(gap.cause) }))] : []),
        ]
      : [el('p', {}, el('b', { textContent: 'The totals agree' }))]),
    el('p', { className: 'fx__fine', textContent: `A, ${check.a}: ${money.format(a)}. B, ${check.b}: ${money.format(b)}.` }),
    ...(gap.parts.length
      ? [
          el(
            'table',
            { className: 'mx__parts' },
            el('thead', {}, el('tr', {}, el('th', { scope: 'col', textContent: 'What makes up the gap' }), el('th', { scope: 'col', textContent: 'A − B' }))),
            el('tbody', {}, ...gap.parts.map((p) => el('tr', {}, el('td', { textContent: labelOf(p.group) }), el('td', { textContent: signed(p.amount) })))),
          ),
        ]
      : []),
  );
  gapBox.hidden = false;
}

function causeOf(id: string): string {
  const n = groups.find((gr) => gr.id === id)?.count ?? 0;
  const [rows, are, have] = [plural(n, 'row'), n === 1 ? 'is' : 'are', n === 1 ? 'has' : 'have'];
  if (id === 'only_a') return `${rows} ${are} only in A`;
  if (id === 'only_b') return `${rows} ${are} only in B`;
  if (id === 'amount') return `${rows} ${have} a different amount`;
  if (id === 'duplicate') return `${rows} ${have} a key that repeats`;
  return 'small differences within the allowed amount';
}

function renderGroups() {
  const clickable = goal() !== 'lookup';
  groupsBox.classList.toggle('mx__groups--pick', clickable);
  groupsBox.replaceChildren(
    ...groups.map((gr) => {
      const kids = [el('b', { textContent: fmt.format(gr.count) }), el('span', { textContent: gr.label })];
      if (!clickable) return el('div', { className: `mx__group mx__group--${gr.id}` }, ...kids);
      const button = el('button', { type: 'button', className: 'mx__pill', ariaPressed: String(gr.id === shown) }, el('span', { textContent: gr.label }), ' ', el('b', { textContent: fmt.format(gr.count) }));
      button.onclick = () => {
        shown = gr.id;
        for (const other of groupsBox.children) other.setAttribute('aria-pressed', String(other === button));
        void pickView();
      };
      return button;
    }),
  );
}

const isDiffer = (id: string): id is DifferGroup => id === 'amount' || id === 'other';

async function pickView() {
  const from = result;
  if (!from) return;
  try {
    await showView(from);
    void saySize();
  } catch (error) {
    if (from.isClosed) return;
    console.error(error);
    say(`Couldn’t show those rows: ${error instanceof Error ? error.message.split('\n')[0] : error}`, true);
  }
}

/** Rows that differ are shown as one row per failed check. */
function viewOf(id: string): View {
  if (goal() === 'lookup' || id === 'all') return {};
  return { group: id, ...(isDiffer(id) && { differFrom: stem('a') }) };
}

/** Rows of the view shown; more than the group's when a row fails several checks. */
let viewRows = 0;
let csvBytes = 0;

async function showView(from: MatchResult) {
  const id = shown;
  const view = viewOf(id);
  const rows = await from.first(view, PREVIEW_ROWS, (select) => engines.a.previewOf(`(${select})`, PREVIEW_ROWS));
  const n = await from.count(view);
  if (from !== result || id !== shown) return;
  viewRows = n;
  csvBytes = 0;
  renderTable(rows);
  const tooLong = n > EXCEL_MAX_ROWS && goal() !== 'reconcile';
  previewNote.textContent =
    n > PREVIEW_ROWS
      ? `Showing the first ${PREVIEW_ROWS} of ${fmt.format(n)}. The ${tooLong ? 'CSV' : 'download'} has them all.${tooLong ? ` An Excel sheet stops at ${fmt.format(EXCEL_MAX_ROWS)} rows.` : ''}`
      : n
        ? ''
        : 'No rows here.';
  renderDownloads();
}

/** Works out about how big a long CSV will be, after the result is on screen, and says so on the button. */
async function saySize() {
  const [from, id, rows] = [result, shown, viewRows];
  if (!from || rows < SIZE_FROM_ROWS) return;
  try {
    const bytes = await from.csvSize(viewOf(id), rows);
    if (from !== result || id !== shown) return;
    csvBytes = bytes;
    renderDownloads();
  } catch (error) {
    if (!from.isClosed) console.error(error);
  }
}

const preparing = new Set<HTMLButtonElement>();

function renderDownloads() {
  const [csv, xlsx] = [$<HTMLButtonElement>('dl-csv'), $<HTMLButtonElement>('dl-xlsx')];
  if (!preparing.has(csv)) {
    csv.disabled = false;
    csv.textContent = csvBytes > BIG_CSV_BYTES ? `Download CSV (about ${(csvBytes / 1024 ** 3).toFixed(1)} GB)` : 'Download CSV';
  }
  if (!preparing.has(xlsx)) {
    xlsx.disabled = viewRows > EXCEL_MAX_ROWS && goal() !== 'reconcile';
    xlsx.textContent = goal() === 'reconcile' ? 'Download report (Excel)' : 'Download Excel';
  }
}

function renderTable({ header, rows }: Rows) {
  const aNames = new Set(columnsOf('a').map((c) => c.name));
  // The list of different amounts ends with the amount in A, in B, and A − B.
  const amounts = goal() === 'reconcile' && shown === 'amount';
  const isAmount = (i: number) => amounts && i >= header.length - 3;
  const show = (v: string, i: number) => (isAmount(i) && v && Number.isFinite(Number(v)) ? exact.format(Number(v)).replace('-', '−') : v);
  const fromB = (h: string) => goal() === 'lookup' && !aNames.has(h);
  const head = el('thead', {}, el('tr', {}, ...header.map((h, i) => el('th', { scope: 'col', textContent: h, className: fromB(h) ? 'is-b' : isAmount(i) ? 'is-num' : '' }))));
  const body = el(
    'tbody',
    {},
    ...rows.map((row) =>
      el('tr', {}, ...row.map((v, i) => el('td', { textContent: show(v, i) || (fromB(header[i]!) ? '—' : ''), title: v, className: fromB(header[i]!) ? (v ? 'is-b' : 'is-b is-null') : isAmount(i) ? 'is-num' : '' }))),
    ),
  );
  previewTable.replaceChildren(head, body);
}

// ── Downloads ────────────────────────────────────────────────────────────────

/**
 * Saves a file, unless the browser couldn't hold it: it only notices when the
 * file is read, and would then cancel the download without a word.
 */
async function save(blob: Blob, extension: string) {
  try {
    await blob.slice(-1).arrayBuffer();
  } catch {
    throw new Error(
      `the browser has no room for a file of about ${formatBytes(blob.size)}. A private window can only keep files in memory, so try a normal one, or free some disk space${goal() === 'lookup' ? '' : ', or download one group at a time'}.`,
    );
  }
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: toFilename(filenameInput.value, extension) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function busy(button: HTMLButtonElement, work: (from: MatchResult, progress: (done: number, of: number) => void) => Promise<void>) {
  const from = result;
  if (!from) return;
  preparing.add(button);
  button.disabled = true;
  button.textContent = 'Preparing…';
  try {
    await work(from, (done, of) => {
      if (of > 1) button.textContent = `Preparing… ${Math.floor((100 * done) / of)}%`;
    });
  } catch (error) {
    if (from.isClosed || error instanceof StaleResult) {
      say('The files or settings changed, so that download was stopped.');
    } else {
      console.error(error);
      say(`Download failed: ${error instanceof Error ? error.message : error}`, true);
    }
  } finally {
    preparing.delete(button);
    renderDownloads();
  }
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function writeXlsx(sheets: { name: string; rows: string[][] }[]): Promise<ArrayBuffer> {
  const worker = new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ArrayBuffer>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(sheets);
  }).finally(() => worker.terminate());
}

const asSheet = ({ header, rows }: Rows) => [header, ...rows];

interface ReportSheet {
  name: string;
  /** Rows as they are, or a view of the result. */
  rows: string[][] | { view: View; count: number };
}

const upTo = (n: number) => Math.min(n, EXCEL_MAX_ROWS);

/** Writes sheets to one workbook: at once when they are small, a piece at a time when they aren't. */
async function writeReport(from: MatchResult, sheets: ReportSheet[], progress: (done: number, of: number) => void): Promise<Blob> {
  const total = sheets.reduce((sum, { rows }) => sum + (Array.isArray(rows) ? 0 : upTo(rows.count)), 0);
  if (total > BIG_REPORT_ROWS) return writeBigReport(from, sheets, total, progress);
  const full = [];
  for (const { name, rows } of sheets) {
    full.push({ name, rows: Array.isArray(rows) ? rows : asSheet(await from.first(rows.view, EXCEL_MAX_ROWS, (select) => engines.a.previewOf(`(${select})`, EXCEL_MAX_ROWS))) });
  }
  return new Blob([await writeXlsx(full)], { type: XLSX_TYPE });
}

async function writeBigReport(from: MatchResult, sheets: ReportSheet[], total: number, progress: (done: number, of: number) => void): Promise<Blob> {
  const worker = new Worker(new URL('./big-excel-worker.ts', import.meta.url), { type: 'module' });
  const send = (request: BigExcelRequest, transfer: Transferable[] = []) =>
    new Promise<Blob | null>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data as Blob | null);
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage(request, transfer);
    });
  try {
    await send({ sheets: sheets.map((s) => s.name) });
    let before = 0;
    for (const { rows } of sheets) {
      await send({ nextSheet: true });
      if (Array.isArray(rows)) {
        await send({ rows });
        continue;
      }
      await from.csvPieces(rows.view, EXCEL_MAX_ROWS, EXCEL_PIECE, (csv, done) => {
        progress(before + done, total);
        return send({ csv }, [csv.buffer]);
      });
      before += upTo(rows.count);
    }
    return new Blob([(await send({ finish: true }))!], { type: XLSX_TYPE });
  } finally {
    worker.terminate();
  }
}

$<HTMLButtonElement>('dl-csv').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async (from, progress) => save(await from.csv(viewOf(shown), progress), 'csv'));

$<HTMLButtonElement>('dl-xlsx').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async (from, progress) => {
    if (goal() !== 'reconcile') {
      const sheet = { name: goal() === 'lookup' ? 'Matched' : 'Compared', rows: { view: viewOf(shown), count: viewRows } };
      await save(await writeReport(from, [sheet], progress), 'xlsx');
      return;
    }
    const views = [];
    for (const gr of groups) {
      const view = viewOf(gr.id);
      views.push({ label: gr.label, view, count: await from.count(view) });
    }
    const cut = views.filter((v) => v.count > EXCEL_MAX_ROWS);
    const summary: string[][] = [
      ['Reconciliation of', loaded.a!.file.name, 'with', loaded.b!.file.name],
      ['Matched on', readyKeys().map((k) => `${k.a} = ${k.b}`).join(', ')],
      [],
      ['Group', 'Rows', 'Explains (A − B)'],
      ...groups.map((gr) => [gr.label, String(gr.count), gr.amount === undefined ? '' : money.format(gr.amount)]),
      [],
      ...(totals
        ? [
            [`Total in A (${totals.aColumn})`, money.format(totals.a)],
            [`Total in B (${totals.bColumn})`, money.format(totals.b)],
            ['Gap to explain (A − B)', money.format(totals.a - totals.b)],
            ...(totals.gap.cause ? [['Main cause', causeOf(totals.gap.cause)]] : []),
          ]
        : []),
      ...(cut.length ? [[]] : []),
      ...cut.map((v) => [`“${v.label}” shows the first ${fmt.format(EXCEL_MAX_ROWS)} of ${fmt.format(v.count)} rows, which is all an Excel sheet holds. Its CSV has them all.`]),
    ];
    const sheets: ReportSheet[] = [{ name: 'Summary', rows: summary }];
    for (const { label, view, count } of views) sheets.push({ name: label.replace(/^./, (c) => c.toUpperCase()), rows: { view, count } });
    await save(await writeReport(from, sheets, progress), 'xlsx');
  });

// ── Wiring ───────────────────────────────────────────────────────────────────

for (const side of ['a', 'b'] as const) {
  const s = slot(side);
  s.root.querySelector<HTMLButtonElement>('[data-choose]')!.onclick = () => s.picker.click();
  s.root.querySelector<HTMLButtonElement>('[data-change]')!.onclick = () => s.picker.click();
  s.picker.onchange = () => {
    const chosen = s.picker.files?.[0];
    s.picker.value = '';
    if (chosen) void openSide(side, chosen);
  };
  s.sheet.onchange = () => loaded[side] && void openSide(side, loaded[side]!.file, Number(s.sheet.value));
}
swapButton.onclick = swap;
$('add-key').onclick = () => (keys.push({ a: '', b: '' }), changed(true));
$('add-check').onclick = () => (checks.push({ a: '', b: '', kind: 'text', tolerance: 0 }), changed(true));
$('bring-all').onclick = () => ((bring = new Set(columnsOf('b').map((c) => c.name))), changed());
$('bring-none').onclick = () => ((bring = new Set()), changed());
cleanBox.onchange = () => changed();
repeatSelect.onchange = () => clearResult();
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="goal"]')) {
  radio.onchange = () => {
    renderGoal();
    clearResult();
    void refreshCounts();
  };
}
$('run').onclick = () => void run();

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
  void dropped([...(e.dataTransfer?.files ?? [])], (e.target as HTMLElement | null)?.closest<HTMLElement>('.mx__slot')?.dataset.side as Side | undefined);
});

/** Two files fill both slots, bigger first; one file goes where it was dropped, or to the first empty slot. */
async function dropped(files: File[], onto?: Side) {
  if (files.length > 2) {
    say('Match takes two files. Drop one or two at a time.', true);
    return;
  }
  if (files.length === 2) {
    const [big, small] = [...files].sort((x, y) => y.size - x.size);
    await openSide('a', big!);
    await openSide('b', small!);
    return;
  }
  const side = onto ?? (!loaded.a ? 'a' : 'b');
  await openSide(side, files[0]!);
}

registerServiceWorker(() => {});
void takeFiles((files) => void dropped(files), (message) => say(message));
