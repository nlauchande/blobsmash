import '../style.css';
import './filter.css';
import './find.css';
import { formatBytes, plural, toFilename } from '../format';
import { takeFiles } from '../handover';
import { registerServiceWorker } from '../pwa';
import { offerRetry } from '../ui/retry';
import { showNumbers } from './amounts';
import { EngineError } from './engine-file';
import { Engine, OpenError, sourceKind, type Opened, type Rows } from './engine';
import {
  displaySql,
  FAMILY_LABEL,
  NO_VALUE,
  OPS,
  problemWith,
  whereSql,
  type Column,
  type Criterion,
  type Match,
} from './query';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const page = document.querySelector<HTMLElement>('main.fx')!;
const picker = $<HTMLInputElement>('picker');
const drop = $('drop');
const status = $('status');
const work = $('work');
const chips = $('chips');
const rulesList = $('rules');
const matchSelect = $<HTMLSelectElement>('match');
const showSql = $<HTMLInputElement>('show-sql');
const sqlBox = $('sql-box');
const sqlPre = $('sql');
const countEl = $('count');
const previewTable = $<HTMLTableElement>('preview');
const previewNote = $('preview-note');
const filenameInput = $<HTMLInputElement>('filename');
const overlay = $('overlay');
const sheetField = $('sheet-field');
const sheetSelect = $<HTMLSelectElement>('sheet');

/** Excel stops at 1,048,576 rows, one of them the header. */
const EXCEL_MAX_ROWS = 1_048_575;
const PREVIEW_ROWS = 100;

/** Find rows shows its two columns from here on, as in find.css. */
const wide = matchMedia('(min-width: 60rem)');

const engine = new Engine();
let file: File | undefined;
let opened: Opened | undefined;
let criteria: Criterion[] = [];
let lastMatched = 0;
/** Each refresh gets a number, so a slow early answer never overwrites a later one. */
let generation = 0;

const fmt = new Intl.NumberFormat();
const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const big = (n: number) => (n >= 100_000 ? short.format(n) : fmt.format(n));

function say(message: string, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

// ── Opening a file ───────────────────────────────────────────────────────────

async function openFile(next: File, sheet?: number) {
  if (!sourceKind(next.name)) {
    say(`“${next.name}” isn’t a CSV, Excel, Parquet or JSON file.`, true);
    return;
  }
  say(
    opened
      ? `Opening ${next.name}…`
      : `Opening ${next.name}… The first time, blobsmash loads its query engine (about 8 MB, then it works offline).`,
  );
  try {
    opened = await engine.open(next, sheet);
  } catch (error) {
    console.error(error);
    opened = undefined;
    file = undefined;
    work.hidden = true;
    drop.hidden = false;
    document.body.classList.remove('is-open');
    const message = error instanceof Error ? error.message : String(error);
    say(error instanceof OpenError ? message : `Couldn’t read ${next.name}: ${message}`, true);
    if (error instanceof EngineError) offerRetry(status, () => void openFile(next, sheet));
    return;
  }
  file = next;
  say('');
  drop.hidden = true;
  work.hidden = false;
  document.body.classList.add('is-open');
  $('file-name').textContent = next.name;
  $('file-meta').textContent = [
    formatBytes(next.size),
    plural(opened.total, 'row'),
    opened.note,
  ]
    .filter(Boolean)
    .join(' · ');
  renderSheets(opened);
  if (sheet === undefined) filenameInput.value = `${next.name.replace(/\.[^.]+$/, '')}-filtered`;
  if (sheet === undefined) $<HTMLDetailsElement>('columns').open = wide.matches;
  $('columns-count').textContent = plural(opened.columns.length, 'column');
  renderChips(opened.columns);
  document.querySelectorAll('datalist').forEach((list) => list.remove());
  criteria = [blankCriterion()];
  renderRules();
  void refresh();
}

/** The sheet picker, shown only for workbooks with more than one sheet of data. */
function renderSheets({ sheets, sheet }: Opened) {
  sheetField.hidden = !sheets || sheets.length < 2;
  if (sheetField.hidden) return;
  sheetSelect.replaceChildren(
    ...sheets!.map((s) => option(String(s.index), `${s.name} (${plural(Math.max(0, s.rows - 1), 'row')})`, s.index === sheet)),
  );
}

sheetSelect.onchange = () => {
  if (file) void openFile(file, Number(sheetSelect.value));
};

function renderChips(columns: Column[]) {
  chips.replaceChildren(
    ...columns.map((c) => {
      const li = document.createElement('li');
      li.className = 'fx__chip';
      li.title = c.type;
      li.append(c.name, Object.assign(document.createElement('small'), { textContent: FAMILY_LABEL[c.family] }));
      return li;
    }),
  );
}

// ── Criteria pickers ─────────────────────────────────────────────────────────

const columnNamed = (name: string) => opened?.columns.find((c) => c.name === name);

function blankCriterion(): Criterion {
  const column = opened!.columns[0]!;
  return { column: column.name, op: OPS[column.family][0]!.op, value: '' };
}

const option = (value: string, label: string, selected: boolean) =>
  Object.assign(document.createElement('option'), { value, textContent: label, selected });

function renderRules() {
  rulesList.replaceChildren(...criteria.map(renderRule));
}

function renderRule(criterion: Criterion, index: number): HTMLLIElement {
  const column = columnNamed(criterion.column)!;
  const li = document.createElement('li');
  li.className = 'fx__rule';

  const colSelect = document.createElement('select');
  colSelect.dataset.role = 'column';
  colSelect.setAttribute('aria-label', 'Column');
  colSelect.append(
    ...opened!.columns.map((c) => option(c.name, `${c.name}  (${FAMILY_LABEL[c.family]})`, c.name === criterion.column)),
  );
  colSelect.onchange = () => {
    const next = columnNamed(colSelect.value)!;
    const keepOp = OPS[next.family].some((o) => o.op === criterion.op);
    criteria[index] = { column: next.name, op: keepOp ? criterion.op : OPS[next.family][0]!.op, value: '' };
    renderRules();
    void refresh();
  };

  const opSelect = document.createElement('select');
  opSelect.dataset.role = 'op';
  opSelect.setAttribute('aria-label', 'Condition');
  opSelect.append(...OPS[column.family].map((o) => option(o.op, o.label, o.op === criterion.op)));
  opSelect.onchange = () => {
    criterion.op = opSelect.value as Criterion['op'];
    renderRules();
    void refresh();
  };

  // The remove button stays beside the value, or beside the comparison when that needs no value.
  const last = Object.assign(document.createElement('div'), { className: 'fx__rule-last' });
  if (NO_VALUE.has(criterion.op)) {
    li.append(colSelect, last);
    last.append(opSelect);
  } else {
    li.append(colSelect, opSelect, last);
    last.append(valueInput(criterion, column, 'value'));
    if (criterion.op === 'between') {
      last.append(Object.assign(document.createElement('span'), { className: 'fx__and', textContent: 'and' }));
      last.append(valueInput(criterion, column, 'value2'));
    }
  }

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'icon-btn';
  remove.setAttribute('aria-label', 'Remove this condition');
  remove.textContent = '✕';
  remove.onclick = () => {
    criteria.splice(index, 1);
    renderRules();
    void refresh();
  };
  last.append(remove);

  const problem = document.createElement('p');
  problem.className = 'fx__rule-problem';
  const why = problemWith(criterion, column);
  // "Type a value" is obvious on an empty box; only say the less obvious ones.
  if (why && why !== 'Type a value') problem.textContent = why;
  li.append(problem);
  return li;
}

function valueInput(criterion: Criterion, column: Column, key: 'value' | 'value2'): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.value = criterion[key] ?? '';
  input.setAttribute('aria-label', key === 'value' ? 'Value' : 'Upper value');
  input.placeholder =
    column.family === 'number' ? '0' : column.family === 'date' ? 'YYYY-MM-DD' : criterion.op === 'in' ? 'a, b, c' : 'value';
  if (column.family === 'number') input.inputMode = 'decimal';
  if (column.family === 'text' && criterion.op !== 'in') void suggest(input, column);
  input.oninput = () => {
    criterion[key] = input.value;
    const problem = input.closest('.fx__rule')!.querySelector('.fx__rule-problem')!;
    const why = problemWith(criterion, column);
    problem.textContent = why && why !== 'Type a value' ? why : '';
    scheduleRefresh();
  };
  return input;
}

/** Offers the column's most common values as you type. */
async function suggest(input: HTMLInputElement, column: Column) {
  const id = `values-${[...column.name].map((ch) => ch.charCodeAt(0).toString(36)).join('')}`;
  input.setAttribute('list', id);
  if (document.getElementById(id)) return;
  const list = document.createElement('datalist');
  list.id = id;
  document.body.append(list);
  try {
    list.append(...(await engine.topValues(column.name)).map((v) => Object.assign(document.createElement('option'), { value: v })));
  } catch {
    // Suggestions are a nicety.
  }
}

$('add').onclick = () => {
  criteria.push(blankCriterion());
  renderRules();
  (rulesList.lastElementChild?.querySelector('select') as HTMLElement | null)?.focus();
};
matchSelect.onchange = () => void refresh();
showSql.onchange = () => {
  sqlBox.hidden = !showSql.checked;
};
$('copy-sql').onclick = () => void navigator.clipboard?.writeText(sqlPre.textContent ?? '');

// ── Live count and preview ───────────────────────────────────────────────────

let timer: number | undefined;
function scheduleRefresh() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void refresh(), 250);
}

const currentWhere = () => whereSql(criteria, opened!.columns, matchSelect.value as Match);

async function refresh() {
  if (!opened || !file) return;
  const mine = ++generation;
  const where = currentWhere();
  sqlPre.textContent = displaySql(file.name, where);
  page.classList.add('is-busy');
  try {
    const matched = await engine.count(where);
    const rows = await engine.preview(where, PREVIEW_ROWS);
    if (mine !== generation) return;
    lastMatched = matched;
    countEl.innerHTML = '';
    countEl.append(
      Object.assign(document.createElement('strong'), { textContent: fmt.format(matched) }),
      ` of ${big(opened.total)} rows match`,
    );
    renderPreview(rows);
    previewNote.textContent =
      matched > PREVIEW_ROWS ? `Showing the first ${PREVIEW_ROWS}. The download has all ${fmt.format(matched)}.` : '';
    $<HTMLButtonElement>('dl-csv').disabled = matched === 0;
    $<HTMLButtonElement>('dl-json').disabled = matched === 0;
    const xlsx = $<HTMLButtonElement>('dl-xlsx');
    xlsx.disabled = matched === 0 || matched > EXCEL_MAX_ROWS;
    xlsx.title = matched > EXCEL_MAX_ROWS ? 'Too many rows for Excel (over 1,048,575). Download CSV instead.' : '';
  } catch (error) {
    if (mine !== generation) return;
    console.error(error);
    countEl.textContent = 'That filter didn’t work. Try a different value.';
  } finally {
    if (mine === generation) page.classList.remove('is-busy');
  }
}

function renderPreview({ header, rows }: Rows) {
  /** The shown values of each number column; undefined for the others. */
  const numbers = header.map((h, i) => (columnNamed(h)?.family === 'number' ? showNumbers(rows.map((row) => row[i]!)) : undefined));
  const head = document.createElement('thead');
  const tr = document.createElement('tr');
  tr.append(...header.map((h, i) => Object.assign(document.createElement('th'), { textContent: h, scope: 'col', className: numbers[i] ? 'is-num' : '' })));
  head.append(tr);
  const body = document.createElement('tbody');
  for (const [n, row] of rows.entries()) {
    const r = document.createElement('tr');
    row.forEach((value, i) => {
      const td = document.createElement('td');
      td.textContent = numbers[i]?.[n] ?? value;
      td.title = value;
      if (numbers[i]) td.className = 'is-num';
      r.append(td);
    });
    body.append(r);
  }
  previewTable.replaceChildren(head, body);
}

// ── Download ─────────────────────────────────────────────────────────────────

function save(bytes: Uint8Array | ArrayBuffer, extension: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: toFilename(filenameInput.value, extension) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function busy(button: HTMLButtonElement, label: string, work: () => Promise<void>) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    await work();
  } catch (error) {
    console.error(error);
    say(`Download failed: ${error instanceof Error ? error.message : error}`, true);
  } finally {
    button.textContent = before;
    button.disabled = lastMatched === 0;
  }
}

$<HTMLButtonElement>('dl-csv').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, 'Preparing…', async () => {
    save(await engine.export(currentWhere(), 'csv'), 'csv', 'text/csv');
  });

$<HTMLButtonElement>('dl-json').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, 'Preparing…', async () => {
    save(await engine.export(currentWhere(), 'json'), 'jsonl', 'application/jsonl');
  });

$<HTMLButtonElement>('dl-xlsx').onclick = (e) =>
  busy(e.currentTarget as HTMLButtonElement, 'Preparing…', async () => {
    const rows = await engine.preview(currentWhere(), Math.min(lastMatched, EXCEL_MAX_ROWS));
    const worker = new Worker(new URL('./excel-export-worker.ts', import.meta.url), { type: 'module' });
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage(rows);
    }).finally(() => worker.terminate());
    save(bytes, 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

// ── Choosing and dropping ────────────────────────────────────────────────────

$('choose').onclick = () => picker.click();
$('another').onclick = () => picker.click();
picker.onchange = () => {
  const chosen = picker.files?.[0];
  picker.value = '';
  if (chosen) void openFile(chosen);
};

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
  const dropped = e.dataTransfer?.files?.[0];
  if (dropped) void openFile(dropped);
});

registerServiceWorker(() => {});
void takeFiles(([first]) => void openFile(first!), (message) => say(message));
