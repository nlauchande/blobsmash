import '../style.css';
import '../filter/filter.css';
import './ask.css';
import queryEngineUrl from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import { Engine, OpenError, sourceKind, type Opened, type Rows } from '../filter/engine';
import { FAMILY_LABEL, NO_VALUE, OPS, problemWith, type Column, type Criterion, type Match } from '../filter/query';
import { formatBytes, plural, toFilename } from '../format';
import { registerServiceWorker } from '../pwa';
import { localToday } from './dates';
import { answer, ANSWER, markUnique, valuesFrom } from './file';
import { interpret } from './interpret';
import type { ValuesOf } from './link';
import type { LocalModel } from './llm';
import type { ModelInfo } from './models';
import { canCalc, describePlan, FN_LABEL, GRAINS, MAX_GROUPS, planProblems, planSql, type Fn, type Grain, type Plan } from './plan';
import { download, hostedModels, importFile, ModelError, open as openModel, remove, stored, type Progress, type Stored } from './store';
import { buildMessages, type AskColumn } from './wire';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const picker = $<HTMLInputElement>('picker');
const status = $('status');
const question = $<HTMLInputElement>('question');
const askButton = $<HTMLButtonElement>('ask');
const thinking = $('thinking');
const reply = $('reply');
const matchSelect = $<HTMLSelectElement>('match');
const samplesBox = $<HTMLInputElement>('samples');
const answerCard = $('answer');
const filenameInput = $<HTMLInputElement>('filename');
const overlay = $('overlay');

const EXCEL_MAX_ROWS = 1_048_575;
const PREVIEW_ROWS = 100;
const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

const engine = new Engine();
let file: File | undefined;
let opened: Opened | undefined;
let columns: AskColumn[] = [];
let valuesOf: ValuesOf = async () => ({ values: [], all: false });
let plan: Plan = { where: [], match: 'all', by: [] };
/** The plan the shown answer came from. */
let answered: Plan | undefined;
let answerRows = 0;

const option = (value: string, label: string, selected: boolean) =>
  Object.assign(document.createElement('option'), { value, textContent: label, selected });
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  Object.assign(element, props);
  return element;
}

function say(message: string, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// ── Opening a file ───────────────────────────────────────────────────────────

async function openFile(next: File, sheet?: number) {
  if (!sourceKind(next.name)) {
    say(`“${next.name}” isn’t a CSV, Excel, Parquet or JSON file.`, true);
    return;
  }
  stopThinking?.abort();
  say(opened ? `Opening ${next.name}…` : `Opening ${next.name}… The first time, blobsmash loads its query engine (about 8 MB, then it works offline).`);
  try {
    opened = await engine.open(next, sheet);
    columns = await markUnique(engine, opened.columns, opened.total);
  } catch (error) {
    console.error(error);
    opened = undefined;
    file = undefined;
    $('work').hidden = true;
    $('drop').hidden = false;
    say(error instanceof OpenError ? error.message : `Couldn’t read ${next.name}: ${messageOf(error)}`, true);
    return;
  }
  file = next;
  valuesOf = valuesFrom(engine);
  say('');
  $('drop').hidden = true;
  $('work').hidden = false;
  $('file-name').textContent = next.name;
  $('file-meta').textContent = [formatBytes(next.size), plural(opened.total, 'row'), plural(columns.length, 'column'), opened.note]
    .filter(Boolean)
    .join(' · ');
  const { sheets } = opened;
  $('sheet-field').hidden = !sheets || sheets.length < 2;
  $('sheet').replaceChildren(
    ...(sheets ?? []).map((s) => option(String(s.index), `${s.name} (${plural(Math.max(0, s.rows - 1), 'row')})`, s.index === opened!.sheet)),
  );
  $('chips').replaceChildren(
    ...columns.map((c) => {
      const li = el('li', { className: 'fx__chip', title: c.type });
      li.dataset.family = c.family;
      li.append(c.name, el('small', { textContent: FAMILY_LABEL[c.family] }));
      return li;
    }),
  );
  if (sheet === undefined) filenameInput.value = `${next.name.replace(/\.[^.]+$/, '')}-answer`;
  document.querySelectorAll('datalist').forEach((list) => list.remove());
  question.value = '';
  reply.hidden = true;
  answerCard.hidden = true;
  answered = undefined;
  renderTries();
  setPlan({ where: [], match: 'all', by: [], calc: { fn: 'count' } });
  void showModel().then(() => getReady());
  void keepForOffline(queryEngineUrl).catch(() => {});
}

$<HTMLSelectElement>('sheet').onchange = (e) => {
  if (file) void openFile(file, Number((e.currentTarget as HTMLSelectElement).value));
};

/** A few questions this file can answer, from its own columns. */
function renderTries() {
  const first = (family: Column['family']) => columns.find((c) => c.family === family && !c.unique);
  const [text, number, date] = [first('text'), first('number'), first('date')];
  const tries = [
    text && `How many rows per ${text.name}?`,
    text && number && `Top 5 ${text.name} by total ${number.name}`,
    date && `How many rows each month by ${date.name}?`,
  ].filter((t) => typeof t === 'string');
  question.placeholder = tries[0] ? `For example: ${tries[0]}` : 'What would you like to know?';
  $('tries').replaceChildren(
    ...tries.map((t) => {
      const li = el('li');
      li.append(
        el('button', {
          type: 'button',
          textContent: t,
          onclick: () => {
            question.value = t;
            question.focus();
          },
        }),
      );
      return li;
    }),
  );
}

/**
 * On a first visit the engines load before the service worker is in charge, so
 * it never saw them. Asking again once it is keeps them for offline use; the
 * browser usually has them at hand, so little or nothing is downloaded twice.
 */
async function keepForOffline(...urls: string[]) {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;
  if (!serviceWorker.controller) await new Promise((resolve) => serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  for (const url of urls) {
    const { href } = new URL(url, document.baseURI);
    if (!(await caches.match(href))) await (await fetch(href)).arrayBuffer();
  }
}

// ── The model ────────────────────────────────────────────────────────────────

let saved: Stored | undefined;
let offered: ModelInfo[] | undefined;
let model: LocalModel | undefined;
let loading: Promise<LocalModel> | undefined;
let transfer: AbortController | undefined;

const modelText = $('model-text');
const progressBar = $<HTMLProgressElement>('progress');

/** Says which model is here, or how to get one. The pickers never need it. */
async function showModel(note = '') {
  const canKeep = 'caches' in window && isSecureContext;
  saved = canKeep ? await stored().catch(() => undefined) : undefined;
  if (!saved && canKeep) offered ??= await hostedModels();
  const none = !saved;
  askButton.disabled = none;
  $('remove').hidden = none;
  $('use-file').hidden = !canKeep || !none;
  $('samples-field').hidden = none;
  $('stop').hidden = true;
  progressBar.hidden = true;
  $('models').replaceChildren();
  $('plan-title').textContent = none ? 'Build it yourself' : 'What to work out';
  modelText.replaceChildren();
  if (note) modelText.append(note, ' ');
  if (saved) {
    modelText.append(
      el('strong', { textContent: saved.name }),
      ` · ${formatBytes(saved.bytes)} kept in this browser · ` +
        (model ? (model.gpu ? 'ready, on your graphics card.' : 'ready, on your processor. A graphics card would be faster.') : 'not loaded yet.') +
        (saved.known ? '' : ' This isn’t a model blobsmash has been tested with, so check its readings with care.'),
    );
    return;
  }
  if (!canKeep) {
    modelText.append('This browser can’t keep a model here, so questions in your own words are off. The pickers below do the same job.');
    return;
  }
  modelText.append(el('strong', { textContent: 'There is no language model here yet.' }), ' Asking in your own words needs one, once. ');
  if (offered!.length > 0) {
    modelText.append('It is kept in this browser, works offline and never sees your rows: only your question and the column names. The words you type are looked up in the file, to see which column they belong to.');
    $('models').append(
      ...offered!.map((m) => {
        const li = el('li');
        li.append(
          el('button', {
            type: 'button',
            className: 'btn btn--small',
            textContent: `Download ${m.name} (${formatBytes(m.bytes)})`,
            onclick: () => void fetchModel((progress, signal) => download(m, progress, signal), `Downloading ${m.name}`),
          }),
          ` ${m.note}`,
        );
        return li;
      }),
    );
  } else {
    modelText.append('This site doesn’t have one to download. If you have a model file (.gguf), you can use it. Until then, use the pickers below: they do the same job.');
  }
}

/** Brings a model in, from this site or from disk, then loads it. */
async function fetchModel(get: (progress: Progress, signal: AbortSignal) => Promise<Stored>, doing: string) {
  transfer?.abort();
  const mine = (transfer = new AbortController());
  $('models').replaceChildren();
  $('use-file').hidden = true;
  $('stop').hidden = false;
  progressBar.hidden = false;
  progressBar.value = 0;
  try {
    await get((done, total) => {
      progressBar.value = done / total;
      modelText.textContent = `${doing}: ${formatBytes(done)} of ${formatBytes(total)}. You can use the pickers meanwhile.`;
    }, mine.signal);
    await showModel();
    await getReady();
  } catch (error) {
    if (mine.signal.aborted) return void showModel('Stopped. What was already downloaded is kept for next time.');
    console.error(error);
    await showModel(error instanceof ModelError ? error.message : `That didn’t work: ${messageOf(error)}.`);
  }
}

$('stop').onclick = () => transfer?.abort();
$('use-file').onclick = () => $('model-picker').click();
$<HTMLInputElement>('model-picker').onchange = (e) => {
  const input = e.currentTarget as HTMLInputElement;
  const chosen = input.files?.[0];
  input.value = '';
  if (chosen) void fetchModel((progress, signal) => importFile(chosen, progress, signal), 'Copying the model into this browser');
};
$('remove').onclick = async () => {
  stopThinking?.abort();
  const old = model;
  model = undefined;
  loading = undefined;
  await old?.close().catch(() => {});
  await remove();
  await showModel('The model is removed.');
};

function loadModel(): Promise<LocalModel> {
  if (loading) return loading;
  let mine: Promise<LocalModel> | undefined;
  mine = (async () => {
    const [{ LocalModel, runtimeUrl }, blob] = await Promise.all([import('./llm'), openModel(saved!)]);
    const loaded = await LocalModel.load(blob);
    if (loading !== mine) {
      // Removed while it was loading.
      await loaded.close();
      throw new Error('the model was removed');
    }
    model = loaded;
    void keepForOffline(runtimeUrl).catch(() => {});
    return loaded;
  })().catch((error) => {
    if (loading === mine) loading = undefined;
    throw error;
  });
  loading = mine;
  return mine;
}

/** Loads the model and has it read the instructions and columns, so the first question is quick. */
async function getReady() {
  if (!saved || !opened) return;
  if (!model) modelText.textContent = `Loading ${saved.name}…`;
  try {
    const ready = await loadModel();
    await showModel();
    if (!stopThinking) await queue(() => ready.warm(buildMessages('', columns)));
  } catch (error) {
    if (!(await stored().catch(() => undefined))) return;
    console.error(error);
    await showModel(`This browser couldn’t run the model (${messageOf(error)}). The pickers below do the same job.`);
  }
}

// ── Asking ───────────────────────────────────────────────────────────────────

let stopThinking: AbortController | undefined;
/** The model does one thing at a time. */
let last: Promise<unknown> = Promise.resolve();
function queue<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
}

/** Common values of the columns that have only a few, for the model to see. Off unless the box is ticked. */
async function withSamples(): Promise<AskColumn[]> {
  if (!samplesBox.checked) return columns;
  return Promise.all(
    columns.map(async (c) => {
      if (c.family !== 'text') return c;
      const { values, all } = await valuesOf(c.name, []);
      return all && values.length <= 20 ? { ...c, samples: await engine.topValues(c.name, 8) } : c;
    }),
  );
}

async function ask() {
  const asked = question.value.trim();
  if (!asked || !opened || !saved) return;
  stopThinking?.abort();
  const mine = (stopThinking = new AbortController());
  reply.hidden = true;
  thinking.hidden = false;
  const started = performance.now();
  const tick = () => {
    const s = Math.round((performance.now() - started) / 1000);
    thinking.textContent = `${model ? 'Reading your question' : 'Loading the model'} on this device… ${s > 2 ? `${s} s` : ''}`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  try {
    const seen = await withSamples();
    const ready = await loadModel();
    const got = await queue(() =>
      interpret(asked, seen, localToday(), { complete: (messages, grammar) => ready.complete(messages, grammar, mine.signal), valuesOf }),
    );
    if (mine.signal.aborted) return;
    if (got.kind === 'plan') {
      answerCard.hidden = true;
      answered = undefined;
      setPlan(got.plan, got.notes, got.unused);
      reply.textContent = `Here is what I understood (${((performance.now() - started) / 1000).toFixed(1)} s). Check it, change anything that’s wrong, then press “Show the answer”.`;
      $('plan').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
    } else if (got.kind === 'cannot') {
      reply.textContent =
        'I don’t think this file can answer that. I can list rows, count them, or find a total, average, smallest or largest, for the whole file or per group. ' +
        'I can’t explain, predict, work out percentages or change the file. If you think it can, say it another way or use the pickers below.';
    } else {
      console.warn(got.why);
      reply.textContent = 'I didn’t get that. Try saying it another way, or use the pickers below.';
    }
    reply.hidden = false;
  } catch (error) {
    if (mine.signal.aborted) return;
    console.error(error);
    reply.textContent = `Something went wrong while reading the question (${messageOf(error)}). The pickers below still work.`;
    reply.hidden = false;
  } finally {
    clearInterval(timer);
    if (stopThinking === mine) {
      stopThinking = undefined;
      thinking.hidden = true;
      void showModel();
    }
  }
}

$('ask-form').onsubmit = (e) => {
  e.preventDefault();
  void ask();
};

// ── The plan: what was understood, or built by hand ──────────────────────────

const columnNamed = (name: string | undefined) => columns.find((c) => c.name === name);

function setPlan(next: Plan, notes: string[] = [], unused: string[] = []) {
  plan = structuredClone(next);
  $('notes').replaceChildren(
    ...unused.map((text) => el('li', { className: 'is-warning', textContent: `I didn’t use “${text}”. If it matters, add it below.` })),
    ...notes.map((textContent) => el('li', { textContent })),
  );
  renderPlan();
}

function renderPlan() {
  matchSelect.value = plan.match;
  renderWhat();
  $('rules').replaceChildren(...plan.where.map(renderRule));
  changed();
}

/** Everything that follows from the plan, without redrawing the pickers being used. */
function changed() {
  const problems = planProblems(plan, columns);
  $('sentence').textContent = problems.length > 0 ? '' : describePlan(plan, columns);
  $('plan-problem').textContent = problems[0] ?? '';
  $<HTMLButtonElement>('run').disabled = problems.length > 0;
  $('sql').textContent = problems.length > 0 ? '' : `${planSql(plan, columns, `'${file!.name.replace(/'/g, "''")}'`)};`;
  answerCard.classList.toggle('is-stale', answered !== undefined && JSON.stringify(answered) !== JSON.stringify(plan));
}

function select(label: string, options: HTMLOptionElement[], onchange: (value: string) => void): HTMLLabelElement {
  const wrap = el('label');
  const box = el('select', { onchange: () => onchange(box.value) });
  box.append(...options);
  if (label) wrap.append(label, ' ');
  else box.setAttribute('aria-label', 'Column');
  wrap.append(box);
  return wrap;
}

/** Show [total of] [amount] for each [city], [highest first], only the first [5]. */
function renderWhat() {
  const parts: HTMLElement[] = [];
  const redraw = () => renderPlan();
  const fns = (Object.keys(FN_LABEL) as Fn[]).filter((fn) => fn === 'count' || columns.some((c) => canCalc(fn, c)));
  parts.push(
    select(
      'Show',
      [option('rows', 'The rows themselves', !plan.calc), ...fns.map((fn) => option(fn, FN_LABEL[fn] + (fn === 'unique' ? '…' : ''), plan.calc?.fn === fn))],
      (value) => {
        const sorted = plan.sort;
        if (value === 'rows') {
          plan = { where: plan.where, match: plan.match, by: [], ...(plan.limit ? { limit: plan.limit } : {}) };
        } else {
          const fn = value as Fn;
          const column = canCalc(fn, columnNamed(plan.calc?.column)) ? plan.calc?.column : columns.find((c) => canCalc(fn, c))?.name;
          plan.calc = fn === 'count' ? { fn } : { fn, column };
          if (sorted) plan.sort = { dir: sorted.dir };
        }
        redraw();
      },
    ),
  );
  const { calc } = plan;
  if (calc && calc.fn !== 'count') {
    parts.push(
      select('', columns.filter((c) => canCalc(calc.fn, c)).map((c) => option(c.name, c.name, c.name === calc.column)), (value) => {
        plan.calc = { fn: calc.fn, column: value };
        redraw();
      }),
    );
  }
  if (calc) {
    for (let i = 0; i <= Math.min(plan.by.length, MAX_GROUPS - 1); i++) {
      const group = plan.by[i];
      parts.push(
        select(
          i === 0 ? 'for each' : 'and each',
          [option('', i === 0 ? '(the whole file)' : '(nothing else)', !group), ...columns.map((c, n) => option(String(n), c.name, c.name === group?.column))],
          (value) => {
            if (value === '') plan.by.splice(i);
            else {
              const column = columns[Number(value)]!;
              plan.by[i] = column.family === 'date' ? { column: column.name, grain: 'month' } : { column: column.name };
            }
            if (plan.by.length === 0) {
              delete plan.sort;
              delete plan.limit;
            }
            redraw();
          },
        ),
      );
      if (group?.grain) {
        parts.push(
          select('by', GRAINS.map((g) => option(g, g, g === group.grain)), (value) => {
            group.grain = value as Grain;
            redraw();
          }),
        );
      }
    }
  }
  if (!calc || plan.by.length > 0) {
    const byTime = plan.by.some((g) => g.grain);
    const now = plan.sort
      ? `${calc ? '' : columns.findIndex((c) => c.name === plan.sort!.column)}:${plan.sort.dir}`
      : calc && !byTime
        ? ':desc'
        : '';
    const orders: [string, string][] = calc
      ? [[':desc', 'highest first'], [':asc', 'lowest first']]
      : columns.flatMap((c, i) => [[`${i}:desc`, `${c.name}, highest first`], [`${i}:asc`, `${c.name}, lowest first`]] as [string, string][]);
    if (!calc || byTime) orders.unshift(['', calc ? 'time' : 'the file’s own order']);
    parts.push(
      select('sorted by', orders.map(([v, l]) => option(v, l, v === now)), (value) => {
        if (value === '') delete plan.sort;
        else {
          const [index, dir] = value.split(':') as [string, 'asc' | 'desc'];
          plan.sort = calc ? { dir } : { column: columns[Number(index)]!.name, dir };
        }
        redraw();
      }),
    );
    const only = el('label');
    const box = el('input', { type: 'text', inputMode: 'numeric', placeholder: 'all', value: plan.limit === undefined ? '' : String(plan.limit) });
    box.oninput = () => {
      const text = box.value.trim();
      if (text === '') delete plan.limit;
      else plan.limit = /^\d+$/.test(text) ? Number(text) : Number.NaN;
      changed();
    };
    only.append('only the first ', box);
    parts.push(only);
  }
  $('what').replaceChildren(...parts);
}

function renderRule(criterion: Criterion, index: number): HTMLLIElement {
  const column = columnNamed(criterion.column)!;
  const li = el('li', { className: 'fx__rule' });

  const pickColumn = el('select');
  pickColumn.dataset.role = 'column';
  pickColumn.setAttribute('aria-label', 'Column');
  pickColumn.append(...columns.map((c) => option(c.name, `${c.name}  (${FAMILY_LABEL[c.family]})`, c.name === criterion.column)));
  pickColumn.onchange = () => {
    const next = columnNamed(pickColumn.value)!;
    const keep = OPS[next.family].some((o) => o.op === criterion.op);
    plan.where[index] = { column: next.name, op: keep ? criterion.op : OPS[next.family][0]!.op, value: '' };
    renderPlan();
  };

  const pickOp = el('select');
  pickOp.dataset.role = 'op';
  pickOp.setAttribute('aria-label', 'Condition');
  pickOp.append(...OPS[column.family].map((o) => option(o.op, o.label, o.op === criterion.op)));
  pickOp.onchange = () => {
    criterion.op = pickOp.value as Criterion['op'];
    renderPlan();
  };
  li.append(pickColumn, pickOp);

  if (!NO_VALUE.has(criterion.op)) {
    li.append(valueInput(criterion, column, 'value'));
    if (criterion.op === 'between') li.append(el('span', { className: 'fx__and', textContent: 'and' }), valueInput(criterion, column, 'value2'));
  }
  const drop = el('button', { type: 'button', className: 'icon-btn', textContent: '✕' });
  drop.setAttribute('aria-label', 'Remove this condition');
  drop.onclick = () => {
    plan.where.splice(index, 1);
    renderPlan();
  };
  li.append(drop);
  return li;
}

function valueInput(criterion: Criterion, column: Column, key: 'value' | 'value2'): HTMLInputElement {
  const input = el('input', { type: 'text', value: criterion[key] ?? '' });
  input.setAttribute('aria-label', key === 'value' ? 'Value' : 'Upper value');
  input.placeholder =
    column.family === 'number' ? '0' : column.family === 'date' ? 'YYYY-MM-DD' : criterion.op === 'in' ? 'a, b, c' : 'value';
  if (column.family === 'number') input.inputMode = 'decimal';
  if (column.family === 'text' && criterion.op !== 'in') void suggest(input, column);
  input.oninput = () => {
    criterion[key] = input.value;
    input.setAttribute('aria-invalid', String(problemWith(criterion, column) !== undefined));
    changed();
  };
  return input;
}

/** Offers the column's most common values as you type. */
async function suggest(input: HTMLInputElement, column: Column) {
  const id = `values-${columns.findIndex((c) => c.name === column.name)}`;
  input.setAttribute('list', id);
  if (document.getElementById(id)) return;
  const list = el('datalist', { id });
  document.body.append(list);
  const values = await engine.topValues(column.name).catch(() => []);
  list.append(...values.map((value) => el('option', { value })));
}

matchSelect.onchange = () => {
  plan.match = matchSelect.value as Match;
  changed();
};
$('add').onclick = () => {
  const column = columns[0]!;
  plan.where.push({ column: column.name, op: OPS[column.family][0]!.op, value: '' });
  renderPlan();
  ($('rules').lastElementChild?.querySelector('select') as HTMLElement | null)?.focus();
};
$<HTMLInputElement>('show-sql').onchange = (e) => {
  $('sql-box').hidden = !(e.currentTarget as HTMLInputElement).checked;
};

// ── The answer ───────────────────────────────────────────────────────────────

$<HTMLButtonElement>('run').onclick = async (e) => {
  const button = e.currentTarget as HTMLButtonElement;
  const mine = structuredClone(plan);
  button.disabled = true;
  try {
    const started = performance.now();
    answerRows = await answer(engine, mine, columns);
    const rows = await engine.previewOf(ANSWER, PREVIEW_ROWS);
    answered = mine;
    renderAnswer(mine, rows, Math.round(performance.now() - started));
  } catch (error) {
    console.error(error);
    answerCard.hidden = true;
    $('plan-problem').textContent = `That didn’t work: ${messageOf(error)}`;
  } finally {
    button.disabled = planProblems(plan, columns).length > 0;
  }
};

const readable = (value: string) => (value !== '' && Number.isFinite(Number(value)) ? fmt.format(Number(value)) : value);

function renderAnswer(of: Plan, rows: Rows, ms: number) {
  const { calc } = of;
  const single = calc !== undefined && of.by.length === 0;
  const headline = $('headline');
  const value = rows.rows[0]?.[0] ?? '';
  const isNumber = calc && (calc.fn === 'count' || calc.fn === 'unique' || columnNamed(calc.column)?.family === 'number');
  headline.replaceChildren(
    el('strong', { textContent: single ? (value === '' ? 'Nothing to work with' : isNumber ? readable(value) : value) : fmt.format(answerRows) }),
    ...(single ? [] : [calc ? ` ${answerRows === 1 ? 'group' : 'groups'}` : ` of ${fmt.format(opened!.total)} rows`]),
    el('small', { textContent: `${ms} ms` }),
  );
  headline.title = single ? value : '';
  $('answer-of').textContent = describePlan(of, columns);
  $('table-wrap').hidden = single || answerRows === 0;
  $('table-note').textContent =
    !single && answerRows > PREVIEW_ROWS ? `Showing the first ${PREVIEW_ROWS}. The download has all ${fmt.format(answerRows)}.` : '';

  const worked = calc ? rows.header.length - 1 : -1;
  const head = el('thead');
  const tr = el('tr');
  tr.append(...rows.header.map((h) => el('th', { textContent: h, scope: 'col' })));
  head.append(tr);
  const body = el('tbody');
  for (const row of rows.rows) {
    const r = el('tr');
    row.forEach((cell, i) => {
      const number = i === worked ? isNumber === true : columnNamed(rows.header[i]!)?.family === 'number';
      const blank = cell === '';
      r.append(
        el('td', {
          textContent: blank ? '(empty)' : i === worked && number ? readable(cell) : cell,
          title: cell,
          className: blank ? 'is-null' : number ? 'is-num' : '',
        }),
      );
    });
    body.append(r);
  }
  $('table').replaceChildren(head, body);
  $<HTMLButtonElement>('dl-csv').disabled = answerRows === 0;
  const xlsx = $<HTMLButtonElement>('dl-xlsx');
  xlsx.disabled = answerRows === 0 || answerRows > EXCEL_MAX_ROWS;
  xlsx.title = answerRows > EXCEL_MAX_ROWS ? 'Too many rows for Excel (over 1,048,575). Download CSV instead.' : '';
  answerCard.hidden = false;
  changed();
  answerCard.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}

function save(bytes: Uint8Array | ArrayBuffer, extension: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  el('a', { href: url, download: toFilename(filenameInput.value, extension) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function preparing(button: HTMLButtonElement, work: () => Promise<void>) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing…';
  try {
    await work();
  } catch (error) {
    console.error(error);
    say(`Download failed: ${messageOf(error)}`, true);
  } finally {
    button.textContent = label;
    button.disabled = false;
  }
}

$('actions').onsubmit = (e) => e.preventDefault();
$('dl-csv').onclick = (e) =>
  void preparing(e.currentTarget as HTMLButtonElement, async () => save(await engine.csvOf(ANSWER), 'csv', 'text/csv'));
$('dl-xlsx').onclick = (e) =>
  void preparing(e.currentTarget as HTMLButtonElement, async () => {
    const rows = await engine.previewOf(ANSWER, Math.min(answerRows, EXCEL_MAX_ROWS));
    const worker = new Worker(new URL('../filter/excel-export-worker.ts', import.meta.url), { type: 'module' });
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
