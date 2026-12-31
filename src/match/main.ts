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
import {
  asTable,
  bOutputName,
  compareSql,
  differenceExpr,
  lookupSql,
  keySummarySql,
  reconcileSql,
  type Check,
  type CheckKind,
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
const totalsBox = $('totals');
const groupsBox = $('groups');
const groupsNote = $('groups-note');
const viewTitle = $('view-title');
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
/** The groups of the last result and the one shown. */
let groups: { id: string; label: string; count: number; where: string }[] = [];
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
}

function buildSql(): string | undefined {
  const ks = readyKeys();
  if (!ks.length) return undefined;
  const clean = cleanBox.checked;
  const bName = stem('b');
  if (goal() === 'lookup') return lookupSql({ keys: ks, bring: [...bring], clean, repeat: repeatSelect.value === 'repeat', bName });
  if (goal() === 'compare') return compareSql({ keys: ks, clean, bName });
  return reconcileSql({ keys: ks, checks: checks.filter((c) => c.a && c.b), clean, bName });
}

const STATUS_LABEL: Record<string, string> = {
  agree: 'agree',
  differ: 'differ',
  only_a: 'only in A',
  only_b: 'only in B',
  duplicate: 'duplicate keys',
};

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
    resultBox.hidden = false;
    filenameInput.value = defaultName();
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
  totalsBox.hidden = true;
  groupsNote.textContent = '';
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
  } else {
    const by = await countBy('status');
    groups = Object.keys(STATUS_LABEL).map((s) => ({ id: s, label: STATUS_LABEL[s]!, count: by.get(s) ?? 0, where: `status = ${quoteText(s)}` }));
    await showTotals();
  }
  shown = g === 'reconcile' ? (groups.find((x) => x.id === 'differ' && x.count) ? 'differ' : 'all') : 'all';
  renderGroups();
  await showView();
}

/** Totals of the first number check, and how much of the gap each group explains. */
async function showTotals() {
  const amount = checks.find((c) => c.kind === 'number' && c.a && c.b);
  if (!amount) return;
  const aCol = quoteIdent(amount.a);
  const bOut = quoteIdent(bOutputName(amount.b, columnsOf('a').map((c) => c.name), stem('b')));
  const dbl = (c: string) => `coalesce(sum(TRY_CAST(${c} AS DOUBLE)), 0)`;
  const [tot] = await engines.a.rows(`SELECT (SELECT ${dbl(aCol)} FROM a) AS ta, (SELECT ${dbl(quoteIdent(amount.b))} FROM b) AS tb`);
  const per = await engines.a.rows(`SELECT status, ${dbl(aCol)} AS sa, ${dbl(bOut)} AS sb FROM ${RESULT} WHERE status <> 'duplicate' GROUP BY 1`);
  const [ta, tb] = [num(tot!.ta), num(tot!.tb)];
  const gap = ta - tb;
  const parts = new Map(per.map((r) => [String(r.status), num(r.sa) - num(r.sb)]));
  parts.set('duplicate', gap - [...parts.values()].reduce((x, y) => x + y, 0));
  for (const gr of groups) (gr as { amount?: number }).amount = parts.get(gr.id) ?? 0;
  totalsBox.replaceChildren(
    ...[
      [`Total in A (${amount.a})`, ta],
      [`Total in B (${amount.b})`, tb],
      ['Gap to explain (A − B)', gap],
    ].map(([label, v], i) => el('div', {}, el('small', { textContent: String(label) }), el('b', { className: i === 2 && Math.abs(v as number) > 0.005 ? 'is-gap' : '', textContent: money.format(v as number) }))),
  );
  totalsBox.hidden = false;
  const nonZero = groups.filter((gr) => Math.abs((gr as { amount?: number }).amount ?? 0) > 0.005);
  groupsNote.textContent = nonZero.length
    ? `The groups explain the whole gap: ${nonZero.map((gr) => `${gr.label} ${money.format((gr as { amount?: number }).amount!)}`).join(' + ')} = ${money.format(gap)}.`
    : 'The two totals agree.';
}

function renderGroups() {
  const clickable = goal() !== 'lookup';
  groupsBox.replaceChildren(
    ...groups.map((gr) => {
      const amount = (gr as { amount?: number }).amount;
      const kids = [el('b', { textContent: fmt.format(gr.count) }), el('span', { textContent: gr.label }), ...(amount !== undefined ? [el('small', { textContent: money.format(amount) })] : [])];
      if (!clickable) return el('div', { className: `mx__group mx__group--${gr.id}` }, ...kids);
      const button = el('button', { type: 'button', className: `mx__group mx__group--${gr.id}`, ariaPressed: String(gr.id === shown) }, ...kids);
      button.onclick = () => {
        shown = gr.id;
        renderGroups();
        void showView();
      };
      return button;
    }),
  );
}

/** For reconcile's "differ": one row per failed check, with both values and A − B. */
function differSql(): string {
  const aNames = columnsOf('a').map((c) => c.name);
  const keyA = readyKeys().map((k) => `CAST(${quoteIdent(k.a)} AS VARCHAR)`).join(` || ' · ' || `);
  const pick = (side: 'a' | 'b') =>
    `CASE f ${checks
      .filter((c) => c.a && c.b)
      .map((c) => `WHEN ${quoteText(c.a)} THEN CAST(${quoteIdent(side === 'a' ? c.a : bOutputName(c.b, aNames, stem('b')))} AS VARCHAR)`)
      .join(' ')} END`;
  const diff = `CASE f ${checks
    .filter((c) => c.a && c.b && c.kind !== 'text')
    .map((c) => {
      const [x, y] = [quoteIdent(c.a), quoteIdent(bOutputName(c.b, aNames, stem('b')))];
      return `WHEN ${quoteText(c.a)} THEN ${differenceExpr(c.kind === 'number' ? 'number' : 'date', x, y)}`;
    })
    .join(' ')} END`;
  return `(SELECT ${keyA} AS "key", f AS "column", ${pick('a')} AS "A · ${stem('a').replace(/"/g, '""')}", ${pick('b')} AS "B · ${stem('b').replace(/"/g, '""')}", ${diff.includes('WHEN') ? diff : 'NULL'} AS "A − B" FROM ${RESULT}, unnest(failed) AS t(f) WHERE status = 'differ')`;
}

function viewSource(): { table: string; where: string } {
  if (goal() === 'reconcile' && shown === 'differ') return { table: differSql(), where: '' };
  const gr = groups.find((x) => x.id === shown);
  return { table: RESULT, where: gr?.where ?? '' };
}

async function showView() {
  const { table, where } = viewSource();
  const gr = groups.find((x) => x.id === shown);
  viewTitle.textContent = goal() === 'lookup' || !gr || gr.id === 'all' ? '' : `${fmt.format(gr.count)} ${gr.label}`;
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
  const fromB = (h: string) => goal() === 'lookup' && !aNames.has(h);
  const head = el('thead', {}, el('tr', {}, ...header.map((h) => el('th', { scope: 'col', textContent: h, className: fromB(h) ? 'is-b' : '' }))));
  const body = el(
    'tbody',
    {},
    ...rows.map((row) =>
      el('tr', {}, ...row.map((v, i) => el('td', { textContent: v || (fromB(header[i]!) ? '—' : ''), title: v, className: fromB(header[i]!) ? (v ? 'is-b' : 'is-b is-null') : '' }))),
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
      ...groups.map((gr) => [gr.label, String(gr.count), (gr as { amount?: number }).amount === undefined ? '' : money.format((gr as { amount?: number }).amount!)]),
      [],
      ...[...totalsBox.querySelectorAll('div')].map((d) => [d.querySelector('small')!.textContent!, d.querySelector('b')!.textContent!]),
    ];
    const sheets = [{ name: 'Summary', rows: summary }];
    for (const gr of groups) {
      const table = gr.id === 'differ' ? differSql() : RESULT;
      const where = gr.id === 'differ' ? '' : gr.where;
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
