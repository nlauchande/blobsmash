// Runs the page's own script against a hand-made stand-in for a browser page: open the sample, play,
// pause, look behind a number, follow another finding, save. It proves the wiring, not the looks.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Desk } from '../../src/film/desk';
import type { FilmRequest } from '../../src/film/protocol';
import { Recorder } from './recorder';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const html = readFileSync('film.html', 'utf8');

class El {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  children: El[] = [];
  text = '';
  attrs: Record<string, string> = {};
  style: Any = {};
  dataset: Any = {};
  hidden = false;
  clientWidth = 900;
  classes = new Set<string>();
  classList = { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c), toggle: (c: string, on?: boolean) => void (on ?? !this.classes.has(c) ? this.classes.add(c) : this.classes.delete(c)) };
  canvas = new Recorder() as Any;
  constructor(readonly tag = 'div') {
    this.canvas.setTransform = () => {};
  }
  get textContent(): string {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this.text;
  }
  set textContent(value: string) {
    this.children = [];
    this.text = value;
  }
  get childElementCount() {
    return this.children.length;
  }
  append(...xs: (El | string)[]) {
    this.children.push(...xs.map((x) => (typeof x === 'string' ? Object.assign(new El('#text'), { text: x }) : x)));
  }
  replaceChildren(...xs: (El | string)[]) {
    this.children = [];
    this.text = '';
    this.append(...xs);
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null;
  }
  querySelectorAll(tag: string): El[] {
    return this.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...c.querySelectorAll(tag)]);
  }
  querySelector(tag: string) {
    return this.querySelectorAll(tag)[0] ?? null;
  }
  getContext() {
    return this.canvas;
  }
  click() {
    this.onclick?.();
  }
  focus() {}
  scrollIntoView() {}
  addEventListener() {}
}

const els: Record<string, El> = {};
for (const [, tag, id] of html.matchAll(/<(\w+)[^>]*\bid="([^"]+)"/g)) els[id!] = new El(tag);
const main = new El('main');
const saved: { name: string; blob: Blob }[] = [];
const frames: ((now: number) => void)[] = [];
let now = 0;
const settle = () => new Promise((r) => setTimeout(r, 30));
const run = (seconds: number) => {
  for (let t = 0; t < seconds && frames.length; t += 0.1) frames.shift()!((now += 100));
};

beforeAll(async () => {
  let blob: Blob;
  vi.stubGlobal('document', {
    hidden: false,
    getElementById: (id: string) => els[id] ?? null,
    querySelector: () => main,
    createElement: (tag: string) => {
      const el = new El(tag);
      if (tag === 'a') el.onclick = () => saved.push({ name: el.download, blob });
      return el;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    body: new El('body'),
  });
  const listen = { addEventListener: () => {} };
  vi.stubGlobal('window', { ...listen, speechSynthesis: undefined, MediaRecorder: undefined });
  vi.stubGlobal('matchMedia', () => ({ matches: false, ...listen }));
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => void frames.push(f));
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  vi.stubGlobal('Option', class extends El { constructor(text: string, value: string, _d: boolean, selected: boolean) { super('option'); this.text = text; this.value = value; this.selected = selected; } });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((blob = b as Blob), 'blob:x'));
  // The worker's own code minus the worker: same Desk, same messages.
  vi.stubGlobal('Worker', class {
    onmessage?: (e: { data: unknown }) => void;
    desk = new Desk();
    async postMessage(q: FilmRequest) {
      const answer = (type: string, more: object) => this.onmessage?.({ data: { id: q.id, type, ...more } });
      if (q.type === 'rows') return answer('rows', this.desk.rows(q.fact));
      if (q.type === 'csv') return answer('csv', { text: this.desk.csv(q.fact) });
      const r = q.type === 'open' ? this.desk.open(q.file.name, new Uint8Array(await q.file.arrayBuffer()), q.sheet) : this.desk.retell(q.measure, q.lead);
      if (typeof r === 'string') answer('problem', { problem: r });
      else answer('film', r);
    }
  });
  await import('../../src/film/main');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('opens the sample, plays, and on pause shows the rows behind a number', async () => {
  await els.sample!.onclick();
  await settle();
  expect(els.status!.textContent).toBe('');
  expect(els.work!.hidden).toBe(false);
  expect(els['file-name']!.textContent).toBe('made-up-bakery-sales.csv');
  expect(els.play!.textContent).toBe('Play');
  expect(els.from!.hidden).toBe(true);
  expect(els.voice!.checked).toBe(false);
  expect(els['voice-label']!.textContent).toBe('No voice on this device');
  expect(els['save-video']!.hidden).toBe(true);

  els.play!.click();
  expect(els.play!.textContent).toBe('Pause');
  run(26);
  expect(els.clock!.textContent).toMatch(/^0:2\d \/ 1:0\d$/);
  expect(els.spoken!.textContent).toMatch(/\w/);
  els.play!.click();
  await settle();
  expect(els.from!.hidden).toBe(false);
  expect(els.facts!.children.length).toBeGreaterThan(3);
  expect(els.proof!.hidden).toBe(false);
  expect(els['proof-table']!.children.length).toBeGreaterThan(1);
  expect(els['proof-table']!.children[0]!.children[0]!.textContent).toBe('Row');
  await els['proof-save']!.onclick();
  await settle();
  expect(saved.at(-1)!.name).toMatch(/^rows behind .*\.csv$/);
});

it('lists what was looked for, and can tell another true finding instead', async () => {
  const lead = () => els.looked!.children.find((li) => li.textContent.startsWith('In the film'))!.textContent;
  expect(lead()).toMatch(/One group behind the change/);
  expect(els.notes!.textContent).toMatch(/June 2025 is only partly in the file/);
  expect(els.script!.textContent).toMatch(/They can't show why/);
  els.looked!.querySelector('button')!.click();
  await settle();
  expect(lead()).toMatch(/One group holding most of it/);
});

it('saves the film as a web page', async () => {
  els['save-html']!.click();
  expect(saved.at(-1)!.name).toBe('Made up bakery sales film.html');
  expect(await saved.at(-1)!.blob.text()).toMatch(/^<!doctype html>/);
});

it('explains a file it cannot use, and does not show a film', async () => {
  els.picker!.files = [new File(['a,b\n1,2\n'], 'tiny.csv')];
  els.picker!.onchange();
  await settle();
  expect(els.status!.textContent).toBe('tiny.csv has fewer than eight usable rows. That is too few for a film.');
  expect(els.work!.hidden).toBe(true);
  els.picker!.files = [new File(['x'], 'photo.png')];
  els.picker!.onchange();
  expect(els.status!.textContent).toMatch(/isn’t a CSV or Excel file/);
});

it('says how many values, and on which rows, for a file with a column per month', async () => {
  const header = ['Shop', ...Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, '0')}`)];
  const text = [header, ...['A', 'B', 'C'].map((g) => [g, ...header.slice(1).map((_, i) => 100 + 10 * i)])].join('\n');
  els.picker!.files = [new File([text], 'wide.csv')];
  els.picker!.onchange();
  await settle();
  els.seek!.value = '3';
  els.seek!.oninput();
  await settle();
  const button = els.facts!.querySelectorAll('button').find((b) => b.textContent === '36')!;
  button.click();
  await settle();
  // Three rows were read as 36 values; it used to say "36 rows of the file: 2 to 4".
  expect(els['proof-rows']!.textContent).toMatch(/^36 values on rows 2 to 4 of the file\./);
});
