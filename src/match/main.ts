/**
 * Match two files: two files go into one local DuckDB (tables `a` and `b`),
 * and the SQL in ./sql.ts looks things up, compares the two lists, or
 * reconciles them. Nothing leaves the browser.
 */
import '../style.css';
import '../filter/filter.css';
import './match.css';
import { formatBytes, plural, toFilename } from '../format';
import { EngineError } from '../filter/engine-file';
import { Engine, OpenError, sourceKind, type Opened, type Rows } from '../filter/engine';
import { quoteIdent, quoteText, type Column } from '../filter/query';
import { registerServiceWorker } from '../pwa';
import { offerRetry } from '../ui/retry';
import { circles } from './circles';
import { explainGap, type Gap } from './gap';
import {
  asTable,
  bOutputName,
  compareSql,
  differGroupExpr,
  differSql,
  lookupSql,
  keySummarySql,
  reconcileSql,
  type Check,
  type CheckKind,
  type DifferGroup,
  type KeyPair,
  type Side,
} from './sql';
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
const RESULT = 'm_result';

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
let lastCounts: { a_matched: number; a_rows: number; b_matched: number; b_rows: number } | undefined;
interface Group {
  id: string;
  label: string;
  count: number;
  where: string;
  /** What the group adds to the gap, A minus B. */
  amount?: number;
}
/** The groups of the last result and the one shown. */
let groups: Group[] = [];
let totals: { a: number; b: number; aColumn: string; bColumn: string; gap: Gap } | undefined;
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
    const opened = await engines[side].open(file, sheet);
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
    lastCounts = undefined;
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
    const sum = await pending.finally(() => clearTimeout(slow));
    if (mine !== generation) return;
    countEl.classList.remove('is-busy');
    lastCounts = { a_matched: sum.a_matched, a_rows: sum.a_rows, b_matched: sum.b_matched, b_rows: sum.b_rows };
    const c = lastCounts;
    const pct = (x: number, of: number) => (of ? ` (${Math.round((100 * x) / of)}%)` : '');
    countEl.replaceChildren(
      el('strong', { textContent: `${fmt.format(c.a_matched)} of ${fmt.format(c.a_rows)}` }),
      ` rows in A${pct(c.a_matched, c.a_rows)} find a match in B`,
      ...(goal() === 'lookup' ? [] : [`; ${fmt.format(c.b_matched)} of ${fmt.format(c.b_rows)} rows in B find one in A`]),
      '.',
    );
    const warn: string[] = [];
    const [ka, ra, kb, rb] = [sum.a_dup_keys, sum.a_dup_rows, sum.b_dup_keys, sum.b_dup_rows];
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

function clearResult() {
  resultBox.hidden = true;
  groups = [];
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

function buildSql(): string | undefined {
  const ks = readyKeys();
  if (!ks.length) return undefined;
  const clean = cleanBox.checked;
  const bName = stem('b');
  if (goal() === 'lookup') return lookupSql({ keys: ks, bring: [...bring], clean, repeat: repeatSelect.value === 'repeat', bName });
  if (goal() === 'compare') return compareSql({ keys: ks, clean, bName });
  return reconcileSql({ keys: ks, checks: readyChecks(), clean, bName });
}

async function run() {
  const sql = buildSql();
  if (!sql) {
    say('Pick a column in each file to match on.', true);
    return;
  }
  const button = $<HTMLButtonElement>('run');
  button.disabled = true;
  say('Matching…');
  try {
    const started = performance.now();
    await engines.a.rows(asTable(sql, RESULT));
    const ms = Math.round(performance.now() - started);
    await showGroups();
    say(`Matched in ${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`}.`);
    filenameInput.value = defaultName();
    renderRecap();
    resultBox.hidden = false;
    fold(true);
    resultBox.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message.split('\n')[0]! : String(error);
    say(
      /out of memory/i.test(message)
        ? `These files are too big to match in this tab: the browser gives it about 3 GB of memory. Try smaller files, or fewer columns.`
        : `That match didn’t work: ${message}`,
      true,
    );
  } finally {
    button.disabled = false;
  }
}

async function countBy(column: string) {
  const rows = await engines.a.rows(`SELECT ${column} AS g, count(*) AS n FROM ${RESULT} GROUP BY 1`);
  return new Map(rows.map((r) => [String(r.g), num(r.n)]));
}

async function showGroups() {
  const g = goal();
  answerBox.hidden = g === 'lookup';
  gapBox.hidden = true;
  totals = undefined;
  if (g === 'lookup') {
    const [{ n } = { n: 0 }] = await engines.a.rows(`SELECT count(*) AS n FROM ${RESULT}`);
    const c = lastCounts!;
    groups = [
      { id: 'all', label: 'rows kept', count: num(n), where: '' },
      { id: 'matched', label: 'matched', count: c.a_matched, where: '' },
      { id: 'missing', label: 'not found', count: c.a_rows - c.a_matched, where: '' },
    ];
  } else if (g === 'compare') {
    const by = await countBy('found_in');
    groups = [
      { id: 'all', label: 'rows', count: [...by.values()].reduce((x, y) => x + y, 0), where: '' },
      ...(['both', 'only A', 'only B'] as const).map((v) => ({ id: v, label: v === 'both' ? 'in both' : `${v.replace('only', 'only in')}`, count: by.get(v) ?? 0, where: `found_in = ${quoteText(v)}` })),
    ];
    const at = (id: string, label: string) => ({ count: by.get(id) ?? 0, label });
    circlesBox.replaceChildren(circles({ onlyA: at('only A', 'only in A'), both: [at('both', 'in both')], onlyB: at('only B', 'only in B') }));
  } else {
    const by = await countBy(groupExpr());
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
      .map((id) => ({ id, label: label[id]!, count: by.get(id) ?? 0, where: `status = ${quoteText(id)}` }))
      .filter((gr) => gr.count);
    const at = (id: string, text: string) => ({ count: by.get(id) ?? 0, label: text });
    circlesBox.replaceChildren(
      circles({
        onlyA: at('only_a', 'only in A'),
        both: [at('agree', 'agree'), { count: (by.get('amount') ?? 0) + (by.get('other') ?? 0), label: 'differ' }],
        onlyB: at('only_b', 'only in B'),
      }),
    );
    await showGap();
  }
  shown = groups[0]?.id ?? '';
  renderGroups();
  await showView();
}

/** A reconciled row's group: its status, with "differ" split into amounts and the rest. */
const groupExpr = () => `CASE WHEN status = 'differ' THEN ${differGroupExpr(readyChecks())} ELSE status END`;

/** Totals of the first number check, and how much of the gap each group explains. */
async function showGap() {
  const check = readyChecks().find((c) => c.kind === 'number');
  if (!check) return;
  const aCol = quoteIdent(check.a);
  const bOut = quoteIdent(bOutputName(check.b, columnsOf('a').map((c) => c.name), stem('b')));
  const dbl = (c: string) => `coalesce(sum(TRY_CAST(${c} AS DOUBLE)), 0)`;
  const [tot] = await engines.a.rows(`SELECT (SELECT ${dbl(aCol)} FROM a) AS ta, (SELECT ${dbl(quoteIdent(check.b))} FROM b) AS tb`);
  const per = await engines.a.rows(`SELECT ${groupExpr()} AS g, ${dbl(aCol)} AS sa, ${dbl(bOut)} AS sb FROM ${RESULT} WHERE status <> 'duplicate' GROUP BY 1`);
  const [a, b] = [num(tot!.ta), num(tot!.tb)];
  const parts = Object.fromEntries(per.map((r) => [String(r.g), num(r.sa) - num(r.sb)]));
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
        void showView();
      };
      return button;
    }),
  );
}

const isDiffer = (id: string): id is DifferGroup => id === 'amount' || id === 'other';

function sourceOf(gr: Group | undefined): { table: string; where: string } {
  if (gr && goal() === 'reconcile' && isDiffer(gr.id)) {
    const [aName, bName] = [stem('a'), stem('b')];
    return { table: differSql({ table: RESULT, group: gr.id, keys: readyKeys(), checks: readyChecks(), aColumns: columnsOf('a').map((c) => c.name), aName, bName }), where: '' };
  }
  return { table: RESULT, where: gr?.where ?? '' };
}

const viewSource = () => sourceOf(groups.find((x) => x.id === shown));

async function showView() {
  const { table, where } = viewSource();
  const rows = await engines.a.previewOf(table, PREVIEW_ROWS, where);
  const [{ n } = { n: 0 }] = await engines.a.rows(`SELECT count(*) AS n FROM ${table}${where ? ` WHERE ${where}` : ''}`);
  renderTable(rows);
  previewNote.textContent = num(n) > PREVIEW_ROWS ? `Showing the first ${PREVIEW_ROWS} of ${fmt.format(num(n))}. The download has them all.` : num(n) ? '' : 'No rows here.';
  const xlsx = $<HTMLButtonElement>('dl-xlsx');
  xlsx.disabled = num(n) > EXCEL_MAX_ROWS && goal() !== 'reconcile';
  xlsx.textContent = goal() === 'reconcile' ? 'Download report (Excel)' : 'Download Excel';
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

function save(bytes: Uint8Array | ArrayBuffer, extension: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  el('a', { href: url, download: toFilename(filenameInput.value, extension) }).click();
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
    say(`Download failed: ${error instanceof Error ? error.message : error}`, true);
  } finally {
    button.textContent = before;
    button.disabled = false;
  }
}

function writeXlsx(sheets: { name: string; rows: string[][] }[]): Promise<ArrayBuffer> {
  const worker = new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ArrayBuffer>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(sheets);
  }).finally(() => worker.terminate());
}

const asSheet = ({ header, rows }: Rows) => [header, ...rows];

$<HTMLButtonElement>('dl-csv').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async () => {
    const { table, where } = viewSource();
    save(await engines.a.csvOf(table, where), 'csv', 'text/csv');
  });

$<HTMLButtonElement>('dl-xlsx').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, async () => {
    const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (goal() !== 'reconcile') {
      const { table, where } = viewSource();
      save(await writeXlsx([{ name: goal() === 'lookup' ? 'Matched' : 'Compared', rows: asSheet(await engines.a.previewOf(table, EXCEL_MAX_ROWS, where)) }]), 'xlsx', xlsxType);
      return;
    }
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
    ];
    const sheets = [{ name: 'Summary', rows: summary }];
    for (const gr of groups) {
      const { table, where } = sourceOf(gr);
      sheets.push({ name: gr.label.replace(/^./, (c) => c.toUpperCase()), rows: asSheet(await engines.a.previewOf(table, EXCEL_MAX_ROWS, where)) });
    }
    save(await writeXlsx(sheets), 'xlsx', xlsxType);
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
