import '../style.css';
import './film.css';
import { toFilename } from '../format';
import { registerServiceWorker } from '../pwa';
import { ask } from './client';
import { speechOf, textOf } from './facts';
import { filmHtml } from './html';
import { makePainter } from './paint';
import { Player } from './player';
import type { FilmProblem, FilmResponse } from './protocol';
import { isReadable } from './read';
import { record, videoType, type Recording } from './record';
import type { Fact, FilmResult } from './types';
import { browserVoice } from './voice';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const page = document.querySelector<HTMLElement>('main.film')!;
const [status, work, drop, overlay] = [$('status'), $('work'), $('drop'), $('overlay')];
const picker = $<HTMLInputElement>('picker');
const [stage, canvas] = [$('stage'), $<HTMLCanvasElement>('canvas')];
const [playButton, seek, clock] = [$<HTMLButtonElement>('play'), $<HTMLInputElement>('seek'), $('clock')];
const [voiceBox, voiceField, voiceLabel] = [$<HTMLInputElement>('voice'), $('voice-field'), $('voice-label')];
const [sheetSelect, measureSelect] = [$<HTMLSelectElement>('sheet'), $<HTMLSelectElement>('measure')];
const [saveVideo, saveHtml, cancel, saveNote] = [$<HTMLButtonElement>('save-video'), $<HTMLButtonElement>('save-html'), $<HTMLButtonElement>('cancel'), $('save-note')];

const painter = makePainter();
const ctx = canvas.getContext('2d')!;
const dark = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const voice = browserVoice(window.speechSynthesis, navigator.language);

let file: File | undefined;
let result: FilmResult | undefined;
let player: Player | undefined;
let recording: Recording | undefined;
/** Goes up with every request, so a slow answer never lands on a newer film. */
let turn = 0;
/** Whether the person has chosen voice on or off themselves. */
let voiceChosen = false;

function say(message: string, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

const PROBLEMS: Record<FilmProblem, string> = {
  empty: 'is empty.',
  'not-csv': 'isn’t a text file, so it can’t be read as CSV.',
  'not-excel': 'isn’t an Excel workbook this page can read.',
  'unsupported-excel': 'is an old .xls file or has a password. Save it as .xlsx without one and try again.',
  'no-table': 'has no table in it.',
  'too-few-rows': 'has fewer than eight usable rows. That is too few for a film.',
};

// ── Opening a file ───────────────────────────────────────────────────────────

async function make(request: Parameters<typeof ask>[0], name: string) {
  const mine = ++turn;
  stopEverything();
  say(`Reading ${name} and looking for its story…`);
  let answer: FilmResponse;
  try {
    answer = await ask(request);
  } catch (error) {
    if (mine !== turn) return;
    console.error(error);
    return fail(`${name} couldn’t be read. ${error instanceof Error ? error.message : ''}`);
  }
  if (mine !== turn) return;
  if (answer.type === 'problem') return fail(`${name} ${PROBLEMS[answer.problem]}`);
  if (answer.type !== 'film') return;
  say('');
  result = answer;
  open(name);
}

function fail(message: string) {
  // A retold film that fails leaves the one on screen alone.
  if (!result) close();
  say(message, true);
}

function openFile(next: File) {
  if (!isReadable(next.name)) return say(`“${next.name}” isn’t a CSV or Excel file.`, true);
  file = next;
  result = undefined;
  void make({ type: 'open', file: next }, next.name);
}

function close() {
  stopEverything();
  result = undefined;
  player = undefined;
  work.hidden = true;
  drop.hidden = false;
  page.classList.remove('is-open');
}

function stopEverything() {
  player?.pause();
  recording?.cancel();
  recording = undefined;
}

function open(name: string) {
  const { film, sheets, sheet, measures, measure, notes } = result!;
  drop.hidden = true;
  work.hidden = false;
  page.classList.add('is-open');
  $('file-name').textContent = name;
  canvas.setAttribute('aria-label', `${film.title}, a film of about a minute. The whole script is further down the page.`);

  fill(sheetSelect, (sheets ?? []).map((s) => [String(s.index), `${s.name} (${s.rows} rows)`]), String(sheet));
  $('sheet-field').hidden = (sheets?.length ?? 0) < 2;
  fill(measureSelect, measures.map((m) => [String(m.column), m.name]), String(measure));
  $('measure-field').hidden = measures.length < 2;

  player = new Player(film, (s, l) => speechOf(film.scenes[s]!.lines[l]!.segments, film.facts), voice, refresh);
  // On by default where there is a voice, unless they said otherwise.
  if (!voiceChosen) voiceBox.checked = voice.available();
  player.setAloud(voiceBox.checked && voice.available());
  seek.max = String(film.dur);
  $('ticks').replaceChildren(
    ...film.scenes.slice(1).map((s) => {
      const tick = document.createElement('i');
      tick.style.left = `${(s.start / film.dur) * 100}%`;
      return tick;
    }),
  );
  $('notes-card').hidden = notes.length === 0;
  list($('notes'), notes);
  showLooked();
  showScript();
  showSaving();
  resize();
  refresh();
}

function fill(select: HTMLSelectElement, options: [value: string, text: string][], chosen: string) {
  select.replaceChildren(...options.map(([value, text]) => new Option(text, value, false, value === chosen)));
}
function list(ul: HTMLElement, items: string[]) {
  ul.replaceChildren(...items.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
}

sheetSelect.onchange = () => file && void make({ type: 'open', file, sheet: Number(sheetSelect.value) }, file.name);
measureSelect.onchange = () => file && void make({ type: 'retell', measure: Number(measureSelect.value) }, file.name);

// ── The film ─────────────────────────────────────────────────────────────────

const shape = () => (stage.clientWidth < 600 ? { W: 720, H: 1080 } : { W: 1280, H: 720 });

function resize() {
  const { W, H } = shape();
  stage.classList.toggle('film__stage--tall', H > W);
  const scale = Math.min(2, Math.max(1, (stage.clientWidth * devicePixelRatio) / W));
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  paint();
}

let line = '';
function paint() {
  if (!player || !result) return;
  const { film } = result;
  painter.draw(ctx, film, player.time, { ...shape(), dark: dark.matches, reduced: calm.matches, paused: !player.playing && player.time > 0 });
  seek.value = String(player.time);
  seek.setAttribute('aria-valuetext', `${clockOf(player.time)} of ${clockOf(film.dur)}`);
  clock.textContent = `${clockOf(player.time)} / ${clockOf(film.dur)}`;
  // Captions for screen readers, unless the film is already talking.
  const { index, u } = painter.sceneAt(film, player.time);
  const scene = film.scenes[index]!;
  const at = painter.lineAt(scene, u);
  const now = at < 0 || !player.playing || player.aloud ? '' : textOf(scene.lines[at]!.segments, film.facts);
  if (now !== line) $('spoken').textContent = line = now;
}
const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

let last = 0;
let ticking = false;
function step(now: number) {
  if (!player?.playing) {
    ticking = false;
    return;
  }
  player.tick((now - last) / 1000);
  last = now;
  paint();
  requestAnimationFrame(step);
}

/** After play, pause, a jump or the end. */
function refresh() {
  if (!player) return;
  playButton.textContent = player.playing ? 'Pause' : player.ended ? 'Play again' : 'Play';
  const paused = !player.playing && player.time > 0;
  $('from').hidden = !paused;
  if (paused) showFacts();
  showVoice();
  paint();
  if (player.playing && !ticking) {
    ticking = true;
    last = performance.now();
    requestAnimationFrame(step);
  }
}

const toggle = () => (player?.playing ? player.pause() : player?.play());
playButton.onclick = toggle;
canvas.onclick = toggle;
$('restart').onclick = () => player?.restart();
seek.oninput = () => {
  player?.pause();
  player?.seek(Number(seek.value));
};
document.addEventListener('visibilitychange', () => document.hidden && player?.pause());

function showVoice() {
  const can = voice.available();
  voiceBox.disabled = !can;
  voiceField.classList.toggle('is-off', !can);
  voiceLabel.textContent = can ? 'Voice' : 'No voice on this device';
}
voiceBox.onchange = () => {
  voiceChosen = true;
  player?.setAloud(voiceBox.checked);
};
// Voices often turn up a moment after the page does.
window.speechSynthesis?.addEventListener?.('voiceschanged', () => {
  if (!voiceChosen && !player?.playing) {
    voiceBox.checked = voice.available();
    player?.setAloud(voiceBox.checked);
  }
  showVoice();
});

// ── Where a number came from ─────────────────────────────────────────────────

let shown = '';
function showFacts() {
  const { film } = result!;
  const { index } = painter.sceneAt(film, player!.time);
  if (shown === `${turn}/${index}` && $('facts').childElementCount) return;
  shown = `${turn}/${index}`;
  const scene = film.scenes[index]!;
  const ids = new Set<string>(scene.hero?.fact ? [scene.hero.fact] : []);
  for (const s of [...scene.lines.flatMap((l) => l.segments), ...(scene.hero?.note ?? [])]) if ('f' in s) ids.add(s.f);
  // Numbers first; names of months and groups after them.
  const facts = [...ids].map((id) => film.facts[id]!).sort((a, b) => Number(a.op.op === 'label') - Number(b.op.op === 'label'));
  $('proof').hidden = true;
  $('facts').replaceChildren(
    ...facts.map((fact) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: fact.text });
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => void prove(fact, button);
      const li = document.createElement('li');
      li.append(button);
      return li;
    }),
  );
  $('facts').querySelector('button')?.click();
}

async function prove(fact: Fact, button: HTMLButtonElement) {
  for (const other of $('facts').querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
  const mine = turn;
  const answer = await ask({ type: 'rows', fact: fact.id });
  if (answer.type !== 'rows' || mine !== turn || button.getAttribute('aria-pressed') !== 'true') return;
  $('proof').hidden = false;
  $('proof-how').textContent = `${fact.how}${fact.exact ? ` Exactly ${fact.exact}.` : ''}`;
  const many = `${fact.rowCount.toLocaleString('en')} ${answer.noun}${fact.rowCount === 1 ? '' : 's'}`;
  $('proof-rows').textContent = `${answer.noun === 'value' ? `${many} on rows ${fact.rowNumbers} of the file.` : `${many} of the file: ${fact.rowNumbers}.`}${answer.total > answer.rows.length ? ` The first ${answer.rows.length}:` : ''}`;
  const cells = (tag: 'th' | 'td', texts: string[]) => {
    const tr = document.createElement('tr');
    tr.append(...texts.map((textContent) => Object.assign(document.createElement(tag), { textContent })));
    return tr;
  };
  $('proof-table').replaceChildren(cells('th', ['Row', ...answer.header]), ...answer.rows.map((r) => cells('td', [String(r.row), ...r.cells])));
  $('proof-save').onclick = async () => {
    const csv = await ask({ type: 'csv', fact: fact.id });
    if (csv.type === 'csv') save(new Blob([csv.text], { type: 'text/csv;charset=utf-8' }), toFilename(`rows behind ${fact.text}`, 'csv'));
  };
}

// ── What was looked for, and the script ──────────────────────────────────────

const VERDICTS = { lead: 'In the film', held: 'Also true', weak: 'Not told', 'not-possible': 'Can’t tell' } as const;

function showLooked() {
  $('looked').replaceChildren(
    ...result!.looked.map((l) => {
      const li = document.createElement('li');
      const verdict = Object.assign(document.createElement('span'), { textContent: VERDICTS[l.verdict] });
      if (l.verdict === 'lead') verdict.className = 'is-lead';
      const body = document.createElement('div');
      body.append(l.label, document.createElement('br'), Object.assign(document.createElement('span'), { textContent: l.why }));
      li.append(verdict, body);
      if (l.verdict === 'held') {
        const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn--small', textContent: 'Tell this one' });
        button.onclick = () => {
          const { measure } = result!;
          void make({ type: 'retell', lead: l.id, ...(measure >= 0 && { measure }) }, file!.name);
          stage.scrollIntoView({ block: 'nearest' });
        };
        li.append(button);
      }
      return li;
    }),
  );
}

function showScript() {
  const { film } = result!;
  $('script').replaceChildren(
    ...film.scenes.map((s) => Object.assign(document.createElement('p'), { className: 'film__fine', textContent: s.lines.map((l) => textOf(l.segments, film.facts)).join(' ') })),
  );
}

// ── Keeping it ───────────────────────────────────────────────────────────────

const video = videoType(window.MediaRecorder, canvas);

function showSaving() {
  const busy = recording !== undefined;
  saveVideo.hidden = !video;
  saveVideo.disabled = saveHtml.disabled = busy;
  cancel.hidden = !busy;
  if (busy) return;
  saveNote.textContent = video
    ? 'The video takes about a minute to record and has captions but no voice: browsers can’t record their own voice. The web page plays offline and shows how each number was worked out, without your rows.'
    : 'This browser can’t record video, so the film saves as a web page. It plays offline and shows how each number was worked out, without your rows.';
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

saveHtml.onclick = () => {
  const { film } = result!;
  save(new Blob([filmHtml(film)], { type: 'text/html;charset=utf-8' }), toFilename(`${film.title} film`, 'html'));
};

const watchTab = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
};

saveVideo.onclick = async () => {
  if (!video || !result) return;
  player?.pause();
  const { film } = result;
  const mine = (recording = record(
    film,
    painter,
    video,
    { ...shape(), dark: dark.matches },
    { canvas: document.createElement('canvas'), Recorder: MediaRecorder, frame: (run) => requestAnimationFrame(run), hidden: () => document.hidden, onVisibility: watchTab },
    (part) => {
      if (recording === mine) saveNote.textContent = `Recording, ${Math.round(part * 100)}% done. Keep this tab in view; it waits while you are away.`;
    },
  ));
  showSaving();
  try {
    const blob = await mine.done;
    if (blob) save(blob, toFilename(`${film.title} film`, video.extension));
  } catch (error) {
    say(`The video couldn’t be made. ${error instanceof Error ? error.message : ''} Saving as a web page still works.`, true);
  }
  if (recording === mine) recording = undefined;
  showSaving();
};
cancel.onclick = () => {
  recording?.cancel();
  recording = undefined;
  showSaving();
};

// ── Page ─────────────────────────────────────────────────────────────────────

$('choose').onclick = () => picker.click();
picker.onchange = () => {
  const next = picker.files?.[0];
  picker.value = '';
  if (next) openFile(next);
};
$('another').onclick = () => {
  close();
  say('');
  $('choose').focus();
};
$('sample').onclick = async () => {
  const { default: text } = await import('./sample.csv?raw');
  openFile(new File([text], 'made-up-bakery-sales.csv', { type: 'text/csv' }));
};

let depth = 0;
const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
window.addEventListener('dragenter', (event) => {
  if (!hasFiles(event)) return;
  depth++;
  overlay.hidden = false;
});
window.addEventListener('dragleave', () => {
  depth = Math.max(0, depth - 1);
  if (depth === 0) overlay.hidden = true;
});
window.addEventListener('dragover', (event) => hasFiles(event) && event.preventDefault());
window.addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  depth = 0;
  overlay.hidden = true;
  const next = event.dataTransfer!.files[0];
  if (next) openFile(next);
});
dark.addEventListener('change', paint);
calm.addEventListener('change', paint);
new ResizeObserver(() => player && resize()).observe(stage);

registerServiceWorker((apply) => {
  const box = Object.assign(document.createElement('div'), { className: 'update' });
  const button = Object.assign(document.createElement('button'), { className: 'btn btn--small', type: 'button', textContent: 'Reload', onclick: apply });
  box.append('A new version is ready.', button);
  document.body.append(box);
});
