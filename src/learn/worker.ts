/// <reference lib="webworker" />
/** Trains and predicts off the main thread. It keeps the model, so the page never holds it; ending the worker cancels. */
import { frameFromCsv, knownAs, type ColumnSpec } from './frame';
import type { Report } from './metrics';
import type { Request, Response } from './protocol';
import { heldBy, ModelFileError, pack, unpack } from './saved';
import { KIND } from './sql';
import { predict, train, TrainError, type Model } from './train';

declare const self: DedicatedWorkerGlobalScope;

const say = (message: Response, transfer: Transferable[] = []) => self.postMessage(message, transfer);

let model: Model | undefined;
/** How the model did, for saving it. Only after training here. */
let tested: { report: Report; trainRows: number } | undefined;
let inputs: ColumnSpec[] = [];
/** Values of each category column seen in training, to count new ones in a second file. */
let known: (Set<string> | undefined)[] = [];
let lines: string[] = [];
let unseen: number[] = [];
let rows = 0;

self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    if (data.type === 'train') learn(data);
    else if (data.type === 'predict') guess(data);
    else if (data.type === 'save') save(data);
    else open(data);
  } catch (error) {
    say({ type: 'failed', message: error instanceof Error ? error.message : String(error), expected: error instanceof TrainError || error instanceof ModelFileError });
  }
};

function learn({ csv, specs, target, task }: Extract<Request, { type: 'train' }>) {
  say({ type: 'progress', done: 0, stage: 'Reading the rows' });
  const frame = frameFromCsv(new Uint8Array(csv), specs);
  let told = 0;
  const trained = train(frame, target, task, {
    onProgress: (done, stage) => {
      const now = performance.now();
      if (now - told < 60 && done < 1) return;
      told = now;
      say({ type: 'progress', done, stage });
    },
  });
  model = trained.model;
  inputs = specs.filter((s) => s.name !== target);
  known = inputs.map((s) => {
    const column = frame.columns.find((c) => c.name === s.name)!;
    return column.kind === 'category' ? new Set(column.levels) : undefined;
  });
  const { report, importance, leaks, twins, trainRows } = trained;
  tested = { report, trainRows };
  say({
    type: 'trained', report, importance, leaks, twins, trainRows, labels: model.labels, kind: model.kind,
    ...(model.kind === 'trees' ? { rounds: model.rounds } : {}),
  });
}

function save({ target, inputs: read, trainedOn, file }: Extract<Request, { type: 'save' }>) {
  if (!model || !tested) throw new Error('No model');
  say({ type: 'saved', text: pack({ model, ...tested, target, inputs: read, trainedOn, file }), holds: heldBy(model, target, read) });
}

function open({ bytes }: Extract<Request, { type: 'open' }>) {
  const opened = unpack(new TextDecoder().decode(bytes));
  model = opened.model;
  inputs = opened.inputs.map(({ name, reading }) => ({ name, kind: KIND[reading] }));
  // Only the values the model uses were saved; any other counts as new.
  known = opened.inputs.map(({ reading }, column) => {
    if (reading !== 'category') return undefined;
    const feature = opened.model.encoder.features.find((f) => f.column === column && f.categorical);
    return new Set(feature?.categorical ? feature.known.keys() : []);
  });
  const { target, inputs: read, score, trainRows, trainedOn, file } = opened;
  say({ type: 'opened', target, inputs: read, score, labels: model.labels, trainRows, trainedOn, file });
}

function guess({ csv, last }: Extract<Request, { type: 'predict' }>) {
  if (!model) throw new Error('No model');
  if (rows === 0) {
    lines = [model.objective.task === 'classification' ? 'k,p\n' : 'p\n'];
    unseen = inputs.map(() => 0);
  }
  const frame = frameFromCsv(new Uint8Array(csv), inputs);
  frame.columns.forEach((column, i) => {
    if (column.kind !== 'category') return;
    column.levels = column.levels.map((level) => knownAs(level, known[i]!));
    const isNew = column.levels.map((level) => !known[i]!.has(level));
    if (isNew.includes(true)) for (const code of column.codes) if (code >= 0 && isNew[code]) unseen[i]!++;
  });
  const made = predict(model, frame);
  const out: string[] = [];
  if (made.task === 'classification') {
    for (let i = 0; i < frame.rows; i++) out.push(`${made.codes[i]},${made.chances[i]!.toFixed(3)}\n`);
  } else {
    // Six significant digits: more would suggest a precision no guess has.
    for (const value of made.values) out.push(`${Number(value.toPrecision(6))}\n`);
  }
  lines.push(out.join(''));
  rows += frame.rows;
  if (!last) {
    say({ type: 'sliced' });
    return;
  }
  const bytes = new TextEncoder().encode(lines.join('')).buffer as ArrayBuffer;
  say({ type: 'predicted', csv: bytes, unseen, rows }, [bytes]);
  [lines, rows] = [[], 0];
}
