import './style.css';
import { formatBytes, plural, toFilename } from './format';
import { isLowResolution, naturalCompare, numberingGaps } from './files';
import {
  acceptFor,
  combineLabel,
  extensionOf,
  KIND_NAMES,
  KINDS,
  kindOf,
  OUTPUT_EXTENSION,
  type Kind,
} from './kinds';
import { takeFiles } from './handover';
import { inspect, merge } from './pdf/client';
import type { InspectResult, PageSize, Problem, Rotation } from './pdf/core';
import { openPreview, type Preview } from './pdf/preview';
import { handleLaunchedFiles, registerServiceWorker } from './pwa';
import { inspectTable, mergeTables } from './table/client';
import type { TableInspectResult, TableProblem } from './table/core';
import { setUpDemo } from './ui/demo';
import { icons } from './ui/icons';
import { makeSortable } from './ui/sortable';

interface Item {
  id: string;
  file: File;
  kind: Kind;
  /** Neither the name nor the type said what the file is, so it is read as the chosen kind. */
  unknownType?: boolean;
  /** `locked` is waiting for a password; `error` can't be merged as it stands. */
  status: 'checking' | 'ready' | 'locked' | 'error';
  pageCount?: number;
  problem?: Problem | TableProblem | { reason: 'crashed' };
  password?: string;
  /** Encrypted at the source; the merged copy won't be. */
  wasEncrypted?: boolean;
  /** The user chose to merge a damaged file's surviving pages. */
  allowPartial?: boolean;
  /** How many pages a damaged file claims to have (more than `pageCount`). */
  declaredPages?: number;
  /** First page, drawn once the file has been read. */
  thumb?: HTMLCanvasElement;
  /** Set for a JPEG or PNG: its format and its size as it is meant to be seen. */
  image?: { format: 'jpeg' | 'png'; width: number; height: number };
  /** For images: a turn clockwise, chosen with the rotate button. */
  rotation?: Rotation;
  /** Whether the strip of page previews is open. */
  expanded?: boolean;
  /** For spreadsheets: data rows, columns (CSV) and sheets (workbooks). */
  rows?: number;
  columns?: number;
  sheets?: number;
}

interface Panel {
  element: HTMLElement;
  observer: IntersectionObserver;
  preview: Promise<Preview>;
}

const THUMB_BOX = { width: 44, height: 56 };
const PAGE_BOX = { width: 96, height: 128 };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const dropZone = $('drop');
const picker = $<HTMLInputElement>('picker');
const chooseButton = $<HTMLButtonElement>('choose');
const dropHint = dropZone.querySelector<HTMLElement>('.drop__hint')!;
const queue = $('queue');
const summary = $('summary');
const clearButton = $<HTMLButtonElement>('clear');
const pruneButton = $<HTMLButtonElement>('prune');
const notes = $('notes');
const list = $<HTMLOListElement>('files');
const actions = $<HTMLFormElement>('actions');
const filename = $<HTMLInputElement>('filename');
const extension = $('ext');
const mergeButton = $<HTMLButtonElement>('merge');
const progress = $('progress');
const status = $('status');
const announcer = $('announcer');
const overlay = $('overlay');
const gapsNote = $('gaps');
const pageSizeField = $('page-size-field');
const pageSizeSelect = $<HTMLSelectElement>('page-size');
const saveSummary = $('save-summary');
const saveChange = $<HTMLButtonElement>('save-change');

let items: Item[] = [];
/** The kind of file being combined, picked by the person. */
let chosen: Kind = 'pdf';
let merging = false;
let downloadUrl: string | undefined;
const rows = new Map<string, HTMLLIElement>();
const panels = new Map<string, Panel>();
/** Small decoded copies of images, for their thumbnails. Freed when the row goes. */
const bitmaps = new Map<string, ImageBitmap>();

// ── Adding files ───────────────────────────────────────────────────────────

/**
 * Adds the files of the chosen kind and turns the rest away with a note. If
 * the list is empty and every file is of one other kind, switch to that kind
 * rather than refuse them all.
 */
function addFiles(files: Iterable<File>): void {
  const incoming = [...files];
  const kinds = new Set(incoming.map((file) => kindOf(file)).filter((kind) => kind !== undefined));
  if (items.length === 0 && kinds.size === 1) {
    const [only] = kinds;
    if (only !== chosen) choose(only!);
  }

  const added: Item[] = [];
  const refused: File[] = [];
  for (const file of incoming) {
    const kind = kindOf(file);
    if (kind && kind !== chosen) refused.push(file);
    else added.push({ id: crypto.randomUUID(), file, kind: chosen, unknownType: !kind, status: 'checking' });
  }
  if (added.length === 0 && refused.length === 0) return;
  // A batch goes in natural name order (Scan 2 before Scan 10), after the files already there.
  added.sort((a, b) => naturalCompare(a.file.name, b.file.name));
  items.push(...added);
  clearStatus();
  if (refused.length > 0) {
    const names = refused.length === 1 ? refused[0]!.name : plural(refused.length, 'file');
    setStatus(
      `${names} ${refused.length === 1 ? "wasn't" : "weren't"} added: only ${chosen === 'pdf' ? 'PDFs and images (JPEG, PNG, HEIC)' : KIND_NAMES[chosen]} are being combined. Choose another kind above to combine those instead.`,
      'error',
    );
  }
  render();
  for (const item of added) void check(item);
}

async function check(item: Item): Promise<void> {
  const { file, password, allowPartial } = item;
  try {
    if (item.kind === 'pdf') applyResult(item, await inspect({ file, password, allowPartial }));
    else applyTableResult(item, await inspectTable({ kind: item.kind, file }));
  } catch {
    // The worker itself fell over, most likely out of memory.
    item.status = 'error';
    item.problem = { reason: 'crashed' };
  }
  if (items.includes(item)) render();
}

function applyResult(item: Item, result: InspectResult | ({ ok: false } & Problem)): void {
  if (result.ok) {
    item.status = 'ready';
    item.problem = undefined;
    item.pageCount = result.pageCount;
    item.wasEncrypted = result.wasEncrypted;
    item.declaredPages = result.declaredPages;
    item.image = result.image;
    if (!item.thumb) queueThumb(item);
    return;
  }
  item.problem = result;
  if (result.reason === 'locked' || result.reason === 'wrong-password') {
    item.status = 'locked';
    item.password = undefined;
  } else {
    item.status = 'error';
  }
}

function applyTableResult(item: Item, result: TableInspectResult): void {
  if (result.ok) {
    item.status = 'ready';
    item.problem = undefined;
    item.rows = result.rows;
    item.columns = result.columns;
    item.sheets = result.sheets;
  } else {
    item.status = 'error';
    item.problem = result;
  }
}

/** Named like an image: its problems are worded for images. */
const looksLikeImage = (item: Item) =>
  ['jpg', 'jpeg', 'png', 'heic', 'heif'].includes(extensionOf(item.file.name)) ||
  item.file.type.startsWith('image/');

function describe(item: Item): string {
  const problem = item.problem;
  switch (problem?.reason) {
    case 'empty':
      return item.file.size === 0 ? 'This file is empty (0 bytes).' : 'This file has no values in it.';
    case 'not-pdf':
      return looksLikeImage(item) ? "This isn't a readable image." : "This isn't a PDF or an image.";
    case 'heic-unsupported':
      return "This browser can't open HEIC photos. Save it as a JPEG and add it again.";
    case 'not-csv':
      return "This isn't a CSV text file.";
    case 'not-excel':
      return "This isn't an Excel workbook, or it's damaged.";
    case 'unsupported-excel':
      return "This is an old .xls file or a password-protected workbook, which can't be opened here. Save it from Excel as an unprotected .xlsx.";
    case 'too-many-rows':
      return 'This CSV has more rows than one Excel sheet can hold.';
    case 'locked':
      return 'Password-protected. Enter the password to include it.';
    case 'wrong-password':
      return "That password didn't work. Try again.";
    case 'unsupported-protection':
      return "This PDF is protected in a way that can't be opened here, such as with a certificate.";
    case 'damaged':
      if (item.image) return "This image is damaged and can't be read.";
      return problem.readablePages > 0
        ? `Damaged: only ${problem.readablePages} of its ${problem.declaredPages ?? 'several'} pages can be read.`
        : "This PDF is damaged and can't be read. Try downloading or exporting it again.";
    default:
      return "Couldn't read this file. It may be too large for this device.";
  }
}

const isRecoverable = (item: Item) =>
  item.status === 'error' && item.problem?.reason === 'damaged' && item.problem.readablePages > 0;

// ── Previews ───────────────────────────────────────────────────────────────

// Thumbnails are a nicety: if pdf.js can't draw a file, the row keeps its
// generic icon and the file still merges.
let thumbQueue: Promise<void> = Promise.resolve();

/** Draws an image's thumbnail, turned by its rotation, from its decoded copy. */
function drawImageThumb(item: Item): void {
  const bitmap = bitmaps.get(item.id);
  if (!bitmap) return;
  const sideways = (item.rotation ?? 0) % 180 !== 0;
  const shown = sideways
    ? { width: bitmap.height, height: bitmap.width }
    : { width: bitmap.width, height: bitmap.height };
  const fit = Math.min(THUMB_BOX.width / shown.width, THUMB_BOX.height / shown.height);
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(shown.width * fit * density));
  canvas.height = Math.max(1, Math.round(shown.height * fit * density));
  canvas.style.width = `${Math.round(shown.width * fit)}px`;
  canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
  const context = canvas.getContext('2d')!;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(((item.rotation ?? 0) * Math.PI) / 180);
  const scale = (fit * density);
  context.drawImage(bitmap, (-bitmap.width * scale) / 2, (-bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
  item.thumb = canvas;
}

function queueThumb(item: Item): void {
  // A damaged file's surviving pages may not line up with what pdf.js makes
  // of it, so don't show previews that could mislead.
  if (item.declaredPages) return;
  if (item.image) {
    const { width, height } = item.image;
    // Decode a small copy only; the browser applies the EXIF orientation.
    const resize =
      width >= height
        ? { resizeWidth: Math.min(width, THUMB_BOX.width * 4) }
        : { resizeHeight: Math.min(height, THUMB_BOX.height * 4) };
    createImageBitmap(item.file, { ...resize, resizeQuality: 'medium' }).then(
      (bitmap) => {
        if (!items.includes(item)) return bitmap.close();
        bitmaps.set(item.id, bitmap);
        drawImageThumb(item);
        render();
      },
      () => undefined, // keep the icon
    );
    return;
  }
  thumbQueue = thumbQueue.then(async () => {
    if (!items.includes(item)) return;
    try {
      const preview = await openPreview(item.file, item.password);
      try {
        const canvas = document.createElement('canvas');
        await preview.renderPage(1, canvas, THUMB_BOX);
        item.thumb = canvas;
        if (items.includes(item)) render();
      } finally {
        preview.close(); // don't keep every file open in pdf.js
      }
    } catch {
      // Keep the icon.
    }
  });
}

function openPanel(item: Item, row: HTMLLIElement): void {
  const element = document.createElement('div');
  element.className = 'file__pages';
  element.id = `pages-${item.id}`;

  if (item.declaredPages) {
    element.textContent = "Previews aren't shown for damaged files. Its readable pages will still be merged.";
    element.classList.add('file__pages--empty');
    row.append(element);
    panels.set(item.id, {
      element,
      observer: new IntersectionObserver(() => undefined),
      preview: Promise.reject(new Error('No preview for damaged files.')),
    });
    return;
  }

  const grid = document.createElement('ol');
  grid.className = 'pages';
  grid.setAttribute('aria-label', `Pages of ${item.file.name}`);
  element.append(grid);

  const preview = openPreview(item.file, item.password);
  preview.catch(() => {
    element.textContent = "Previews aren't available for this file. It will still be merged.";
    element.classList.add('file__pages--empty');
  });

  // Only draw pages as they scroll into view; a 500-page file shouldn't
  // render 500 canvases up front.
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const tile = entry.target as HTMLElement;
        const canvas = document.createElement('canvas');
        preview
          .then((p) => p.renderPage(Number(tile.dataset.page), canvas, PAGE_BOX))
          .then(
            () => tile.querySelector('.page__sheet')!.replaceChildren(canvas),
            () => tile.classList.add('is-blank'),
          );
      }
    },
    { root: element, rootMargin: '160px 0px' },
  );

  for (let page = 1; page <= (item.pageCount ?? 0); page++) {
    const tile = document.createElement('li');
    tile.className = 'page';
    tile.dataset.page = String(page);
    tile.innerHTML = `<span class="page__sheet"></span><span class="page__number">${page}</span>`;
    grid.append(tile);
    observer.observe(tile);
  }

  row.append(element);
  panels.set(item.id, { element, observer, preview });
}

function closePanel(id: string): void {
  const panel = panels.get(id);
  if (!panel) return;
  panel.observer.disconnect();
  panel.preview.then((p) => p.close()).catch(() => undefined);
  panel.element.remove();
  panels.delete(id);
}

/** Files from a drop, ignoring folders (which browsers hand over as empty pseudo-files). */
function droppedFiles(data: DataTransfer): File[] {
  const files: File[] = [];
  for (const entry of data.items) {
    if (entry.kind !== 'file' || entry.webkitGetAsEntry?.()?.isDirectory) continue;
    const file = entry.getAsFile();
    if (file) files.push(file);
  }
  return files;
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
let dragDepth = 0;

window.addEventListener('dragenter', (event) => {
  if (!hasFiles(event)) return;
  dragDepth++;
  overlay.hidden = false;
});
window.addEventListener('dragleave', (event) => {
  if (!hasFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) overlay.hidden = true;
});
window.addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault(); // allow the drop instead of navigating to the file
  event.dataTransfer!.dropEffect = merging ? 'none' : 'copy';
});
window.addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  overlay.hidden = true;
  if (merging) return;
  const files = droppedFiles(event.dataTransfer!);
  if (files.length === 0) setStatus("Folders can't be added — drop the files themselves.", 'error');
  addFiles(files);
});

// ── The folded save bar on a phone ─────────────────────────────────────────

/** Says in one line what the folded fields hold, such as "merged.pdf, A4". */
function showSaveSummary(): void {
  const name = toFilename(filename.value, extension.textContent!.slice(1));
  saveSummary.textContent = chosen === 'pdf' ? `${name}, ${pageSizeSelect.selectedOptions[0]!.text}` : name;
}
filename.addEventListener('input', showSaveSummary);
pageSizeSelect.addEventListener('change', showSaveSummary);
saveChange.addEventListener('click', () => {
  const open = saveChange.getAttribute('aria-expanded') === 'false';
  saveChange.setAttribute('aria-expanded', String(open));
  saveChange.textContent = open ? 'Done' : 'Change';
});

// ── Choosing the kind of file ──────────────────────────────────────────────

const kindPicker = $<HTMLFieldSetElement>('kind');
for (const label of kindPicker.querySelectorAll<HTMLElement>('[data-kind]')) {
  label.querySelector('input')!.insertAdjacentHTML('afterend', icons[label.dataset.kind as Kind]);
}

/** Switches the kind being combined. Files of the old kind can't stay, so the list is cleared. */
function choose(kind: Kind): void {
  if (kind === chosen) return;
  const dropped = items.length;
  chosen = kind;
  items = [];
  clearStatus();
  kindPicker.querySelector<HTMLInputElement>(`input[value="${kind}"]`)!.checked = true;
  picker.accept = acceptFor(kind);
  history.replaceState(null, '', kind === 'pdf' ? location.pathname : `#${kind}`);
  if (dropped > 0) announcer.textContent = `Now combining ${KIND_NAMES[kind]}. ${plural(dropped, 'file')} cleared from the list.`;
  render();
}

kindPicker.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  if (merging) {
    kindPicker.querySelector<HTMLInputElement>(`input[value="${chosen}"]`)!.checked = true;
    return;
  }
  choose(input.value as Kind);
});

picker.accept = acceptFor(chosen);
// A link such as blobsmash.com/#csv opens with that kind chosen.
function followLink(): void {
  const linked = location.hash.slice(1) as Kind;
  if (KINDS.includes(linked) && !merging) choose(linked);
}
followLink();
window.addEventListener('hashchange', followLink);
setUpDemo();

chooseButton.addEventListener('click', () => picker.click());
picker.addEventListener('change', () => {
  addFiles(picker.files ?? []);
  picker.value = ''; // so choosing the same file again still fires `change`
});

// ── The list ───────────────────────────────────────────────────────────────

function createRow(item: Item): HTMLLIElement {
  const row = document.createElement('li');
  row.className = 'file';
  row.dataset.id = item.id;
  row.innerHTML = `
    <button class="file__grip" type="button">${icons.grip}</button>
    <span class="file__index" aria-hidden="true"></span>
    <button class="file__thumb" type="button" data-action="pages" tabindex="-1" aria-hidden="true"></button>
    <div class="file__body">
      <p class="file__name"></p>
      <p class="file__meta">
        <button class="file__toggle" type="button" data-action="pages" aria-expanded="false" aria-controls="pages-${item.id}"><span></span>${icons.chevron}</button><span class="file__detail"></span><span class="file__badge" hidden title="Under 150 pixels per inch on A4, so it may print blurry.">Low quality</span>
      </p>
      <form class="file__fix unlock" hidden>
        <input type="password" name="password" autocomplete="off" placeholder="Password" required />
        <button class="btn btn--small" type="submit">Unlock</button>
      </form>
      <div class="file__fix recover" hidden>
        <button class="btn btn--small" type="button" data-action="recover"></button>
      </div>
    </div>
    <div class="file__tools">
      <button class="icon-btn" type="button" data-action="rotate" hidden>${icons.rotate}</button>
      <button class="icon-btn" type="button" data-action="up">${icons.up}</button>
      <button class="icon-btn" type="button" data-action="down">${icons.down}</button>
      <button class="icon-btn icon-btn--danger" type="button" data-action="remove">${icons.remove}</button>
    </div>`;
  const name = row.querySelector<HTMLElement>('.file__name')!;
  name.textContent = item.file.name;
  name.title = item.file.name;
  const label = (action: string, text: string) =>
    row.querySelector(`[data-action="${action}"]`)!.setAttribute('aria-label', text);
  label('up', `Move ${item.file.name} up`);
  label('down', `Move ${item.file.name} down`);
  label('remove', `Remove ${item.file.name}`);
  label('rotate', `Rotate ${item.file.name} clockwise`);
  const grip = row.querySelector<HTMLElement>('.file__grip')!;
  grip.setAttribute('aria-label', `Reorder ${item.file.name}`);
  grip.title = 'Drag to reorder, or press the arrow keys';
  row
    .querySelector('.unlock input')!
    .setAttribute('aria-label', `Password for ${item.file.name}`);
  return row;
}

function tableDetail(item: Item): string {
  if (item.kind === 'csv') return `${plural(item.rows ?? 0, 'row')} · ${plural(item.columns ?? 0, 'column')}`;
  return `${plural(item.sheets ?? 0, 'sheet')} · ${plural(item.rows ?? 0, 'row')}`;
}

function updateRow(row: HTMLLIElement, item: Item, index: number): void {
  row.dataset.status = item.status;
  row.dataset.kind = item.kind;
  row.querySelector('.file__index')!.textContent = String(index + 1);

  // Only touch the thumbnail when what it shows changes, so a drawn canvas
  // isn't thrown away on every re-render.
  const thumb = row.querySelector<HTMLButtonElement>('.file__thumb')!;
  const shows =
    item.status === 'error'
      ? 'alert'
      : item.status === 'locked'
        ? 'lock'
        : item.status === 'ready' && item.thumb
          ? 'page'
          : item.kind;
  if (thumb.dataset.shows !== shows || (shows === 'page' && thumb.firstChild !== item.thumb)) {
    thumb.dataset.shows = shows;
    if (shows === 'page') thumb.replaceChildren(item.thumb!);
    else thumb.innerHTML = icons[shows];
  }
  const isImage = item.status === 'ready' && Boolean(item.image);
  const pages = item.kind === 'pdf' && item.status === 'ready' && !isImage;
  thumb.disabled = !pages;
  thumb.title = pages ? (item.expanded ? 'Hide pages' : 'Show pages') : '';

  const size = formatBytes(item.file.size);
  const toggle = row.querySelector<HTMLButtonElement>('.file__toggle')!;
  const detail = row.querySelector<HTMLElement>('.file__detail')!;
  toggle.hidden = !pages;
  if (item.status === 'checking') {
    detail.textContent = `Reading… · ${size}`;
  } else if (item.status === 'ready' && item.kind !== 'pdf') {
    detail.textContent = `${tableDetail(item)} · ${size}`;
  } else if (isImage) {
    detail.textContent = `1 page · ${size}`;
  } else if (item.status === 'ready') {
    toggle.firstElementChild!.textContent = plural(item.pageCount ?? 0, 'page');
    toggle.setAttribute('aria-expanded', String(Boolean(item.expanded)));
    detail.textContent = [
      '',
      size,
      item.wasEncrypted ? 'unlocked' : '',
      item.declaredPages ? `${item.declaredPages - (item.pageCount ?? 0)} lost to damage` : '',
    ]
      .filter((part, i) => i === 0 || part)
      .join(' · ')
      .trimStart();
  } else if (item.status === 'locked' || isRecoverable(item)) {
    detail.textContent = describe(item);
  } else {
    detail.textContent = `${describe(item)} It will be skipped.`;
  }

  const unlock = row.querySelector<HTMLFormElement>('.unlock')!;
  unlock.hidden = item.status !== 'locked';
  for (const control of unlock.elements) (control as HTMLInputElement).disabled = merging;
  const passwordInput = unlock.querySelector('input')!;
  if (item.problem?.reason === 'wrong-password') passwordInput.setAttribute('aria-invalid', 'true');
  else passwordInput.removeAttribute('aria-invalid');

  const recover = row.querySelector<HTMLElement>('.recover')!;
  recover.hidden = !isRecoverable(item);
  if (!recover.hidden && item.problem?.reason === 'damaged') {
    const button = recover.querySelector('button')!;
    button.textContent = `Use the ${plural(item.problem.readablePages, 'readable page')}`;
    button.disabled = merging;
  }

  const open = pages && Boolean(item.expanded);
  if (open && !panels.has(item.id)) openPanel(item, row);
  else if (!open) closePanel(item.id);

  row.querySelector<HTMLButtonElement>('[data-action="up"]')!.disabled = merging || index === 0;
  row.querySelector<HTMLButtonElement>('[data-action="down"]')!.disabled =
    merging || index === items.length - 1;
  row.querySelector<HTMLButtonElement>('[data-action="remove"]')!.disabled = merging;
  const rotate = row.querySelector<HTMLButtonElement>('[data-action="rotate"]')!;
  rotate.hidden = !isImage;
  rotate.disabled = merging;
  row.querySelector<HTMLElement>('.file__badge')!.hidden =
    !isImage || !isLowResolution(item.image!.width, item.image!.height);
  row.querySelector<HTMLButtonElement>('.file__grip')!.disabled = merging || items.length < 2;
}

/** The warning about gaps in numbered names, such as no Scan 9 between Scan 8 and Scan 10. */
function gapsMessage(): string {
  if (chosen !== 'pdf') return '';
  return numberingGaps(items.map((item) => item.file.name))
    .map(({ after, before, missing }) => {
      const numbers =
        missing.length === 1 ? `file numbered ${missing[0]}` : `files numbered ${missing[0]} to ${missing.at(-1)}`;
      return `No ${numbers} between ${after} and ${before}.`;
    })
    .join(' ');
}

/** The combined file's extension: a list of .tsv files makes a .tsv. */
function outputExtension(sources: Item[]): string {
  if (chosen === 'csv' && sources[0] && extensionOf(sources[0].file.name) === 'tsv') return 'tsv';
  return OUTPUT_EXTENSION[chosen];
}

function render(): void {
  const live = new Set(items.map((item) => item.id));
  for (const [id, row] of rows) {
    if (live.has(id)) continue;
    bitmaps.get(id)?.close();
    bitmaps.delete(id);
    closePanel(id);
    row.remove();
    rows.delete(id);
  }
  items.forEach((item, index) => {
    let row = rows.get(item.id);
    if (!row) {
      row = createRow(item);
      rows.set(item.id, row);
    }
    updateRow(row, item, index);
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
  });

  const ready = items.filter((item) => item.status === 'ready');
  const rowCount = ready.reduce((sum, item) => sum + (item.kind === 'pdf' ? 0 : (item.rows ?? 0)), 0);
  const checking = items.some((item) => item.status === 'checking');
  const skipped = items.filter((item) => item.status === 'error').length;
  const locked = items.filter((item) => item.status === 'locked').length;
  const pages = ready.reduce((sum, item) => sum + (item.pageCount ?? 0), 0);

  const empty = items.length === 0;
  queue.hidden = empty;
  dropZone.classList.toggle('drop--compact', !empty);
  const noun = chosen === 'excel' ? 'workbooks' : KIND_NAMES[chosen];
  chooseButton.textContent = empty ? `Choose ${noun}` : `Add more ${noun}`;
  dropZone.setAttribute('aria-label', `Add ${KIND_NAMES[chosen]}`);
  for (const input of kindPicker.querySelectorAll('input')) input.disabled = merging;
  chooseButton.classList.toggle('btn--primary', empty);
  chooseButton.disabled = merging;
  dropHint.textContent = empty ? 'or drop them anywhere on this page' : 'or drop them anywhere';
  clearButton.disabled = merging;
  pruneButton.disabled = merging;
  pruneButton.hidden = skipped === 0;
  filename.disabled = merging;
  extension.textContent = `.${outputExtension(ready)}`;
  pageSizeField.hidden = chosen !== 'pdf';
  pageSizeSelect.disabled = merging;
  showSaveSummary();
  gapsNote.textContent = gapsMessage();

  notes.textContent = [
    locked > 0
      ? `${plural(locked, 'locked file')} will be left out unless you unlock ${locked === 1 ? 'it' : 'them'}.`
      : '',
    ready.some((item) => item.wasEncrypted)
      ? "The combined PDF won't be password-protected."
      : '',
    chosen === 'excel'
      ? 'Each sheet keeps its values, dates, column widths and merged cells. Formatting, charts and formulas are not copied: a formula cell keeps its last result.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  summary.textContent = [
    plural(items.length, 'file'),
    pages > 0 ? plural(pages, 'page') : '',
    chosen !== 'pdf' && ready.length > 0 ? plural(rowCount, 'row') : '',
    locked > 0 ? `${locked} locked` : '',
    skipped > 0 ? `${skipped} skipped` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  mergeButton.disabled = merging || checking || ready.length < 2;
  if (merging) {
    // Label is driven by merge progress.
  } else if (checking) {
    mergeButton.textContent = 'Reading files…';
  } else if (ready.length < 2) {
    mergeButton.textContent = `Add at least 2 ${KIND_NAMES[chosen]}`;
  } else {
    mergeButton.textContent = combineLabel(chosen, ready.length);
  }
}

function move(from: number, to: number, focus?: 'grip' | 'up' | 'down'): void {
  if (merging || to < 0 || to >= items.length || from === to) return;
  const [item] = items.splice(from, 1);
  if (!item) return;
  items.splice(to, 0, item);
  render();
  announcer.textContent = `${item.file.name} moved to position ${to + 1} of ${items.length}.`;
  if (!focus) return;
  // Re-inserting a row drops focus, and a button that hit the end of the
  // list is now disabled; put focus back somewhere useful.
  const row = rows.get(item.id)!;
  const wanted =
    focus === 'grip'
      ? row.querySelector<HTMLButtonElement>('.file__grip')
      : row.querySelector<HTMLButtonElement>(`[data-action="${focus}"]`);
  const fallback = row.querySelector<HTMLButtonElement>(
    `[data-action="${focus === 'up' ? 'down' : 'up'}"]`,
  );
  (wanted && !wanted.disabled ? wanted : fallback)?.focus();
}

function remove(index: number): void {
  const [item] = items.splice(index, 1);
  if (!item) return;
  render();
  announcer.textContent = `${item.file.name} removed.`;
  // Keep keyboard users in the list rather than dumping focus on <body>.
  const next = items[Math.min(index, items.length - 1)];
  const target = next
    ? rows.get(next.id)?.querySelector<HTMLButtonElement>('[data-action="remove"]')
    : chooseButton;
  target?.focus();
}

const indexOfRow = (target: Element) =>
  items.findIndex((item) => item.id === target.closest<HTMLElement>('.file')?.dataset.id);

list.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-action]');
  if (!button) return;
  const index = indexOfRow(button);
  if (index < 0) return;
  const action = button.dataset.action;
  if (action === 'up') move(index, index - 1, 'up');
  else if (action === 'down') move(index, index + 1, 'down');
  else if (action === 'remove') remove(index);
  else if (action === 'rotate') {
    const item = items[index]!;
    item.rotation = (((item.rotation ?? 0) + 90) % 360) as Rotation;
    drawImageThumb(item);
    render();
    announcer.textContent = `${item.file.name} turned to ${item.rotation} degrees.`;
  }
  else if (action === 'pages') {
    const item = items[index]!;
    item.expanded = !item.expanded;
    render();
  } else if (action === 'recover') {
    const item = items[index]!;
    item.allowPartial = true;
    item.status = 'checking';
    render();
    rows.get(item.id)?.querySelector<HTMLElement>('.file__grip')?.focus();
    void check(item);
  }
});

// Unlocking a password-protected file.
list.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const item = items[indexOfRow(form)];
  const input = form.querySelector<HTMLInputElement>('input')!;
  if (!item || merging || !input.value) return;

  item.password = input.value;
  item.status = 'checking';
  input.value = '';
  render();
  await check(item);

  const row = rows.get(item.id);
  if (!row) return;
  const outcome = item.status as Item['status']; // `check` changed it; undo TS narrowing
  if (outcome === 'locked') {
    row.querySelector<HTMLInputElement>('.unlock input')?.focus();
    announcer.textContent = `That password didn't open ${item.file.name}.`;
  } else if (outcome === 'ready') {
    row.querySelector<HTMLElement>('.file__toggle')?.focus();
    announcer.textContent = `${item.file.name} unlocked.`;
  }
});

list.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  const grip = (event.target as Element).closest('.file__grip');
  if (!grip) return;
  event.preventDefault();
  const index = indexOfRow(grip);
  move(index, index + (event.key === 'ArrowUp' ? -1 : 1), 'grip');
});

makeSortable(list, { item: '.file', handle: '.file__grip', onMove: (from, to) => move(from, to) });

pruneButton.addEventListener('click', () => {
  items = items.filter((item) => item.status !== 'error');
  render();
  clearButton.focus();
});

clearButton.addEventListener('click', () => {
  items = [];
  clearStatus();
  render();
  chooseButton.focus();
});

// ── Merging ────────────────────────────────────────────────────────────────

function setStatus(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  status.dataset.kind = kind;
  status.textContent = message;
}

function clearStatus(): void {
  status.textContent = '';
  delete status.dataset.kind;
}

function setProgress(fraction: number | null): void {
  progress.hidden = fraction === null;
  progress.querySelector('span')!.style.width = `${Math.round((fraction ?? 0) * 100)}%`;
}

function download(url: string, name: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

/** Downloads the result and offers it again in the status line. */
function deliver(blob: Blob, name: string, message: string): void {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = URL.createObjectURL(blob);
  download(downloadUrl, name);
  setStatus(message, 'success');
  const again = document.createElement('a');
  again.href = downloadUrl;
  again.download = name;
  again.textContent = 'Download again';
  status.append(again);
}

async function combineTables(sources: Item[], ext: string): Promise<void> {
  const outcome = await mergeTables(
    sources.map(({ kind, file }) => ({ kind: kind as 'csv' | 'excel', file })),
    ({ done, total }) => {
      setProgress(done / (total + 1));
      mergeButton.textContent = done < total ? `Combining ${done + 1} of ${total}…` : 'Writing the file…';
    },
  );
  if (!outcome.ok) {
    const culprit = sources[outcome.index]!;
    applyTableResult(culprit, { ok: false, ...outcome.problem });
    setStatus(
      `${culprit.file.name} couldn't be combined, so nothing was downloaded. It has been flagged in the list — combine again to continue without it.`,
      'error',
    );
    return;
  }
  const name = toFilename(filename.value, ext);
  const what =
    outcome.format === 'xlsx' ? plural(outcome.sheets, 'sheet') : plural(outcome.rows, 'row');
  deliver(
    outcome.blob,
    name,
    `Combined ${plural(sources.length, 'file')} into ${name} — ${what}, ${formatBytes(outcome.blob.size)}. ${
      outcome.alignedByName ? 'Their header rows differed, so columns were lined up by name. ' : ''
    }`,
  );
}

actions.addEventListener('submit', async (event) => {
  event.preventDefault();
  const sources = items.filter((item) => item.status === 'ready');
  if (merging || sources.length < 2) return;

  merging = true;
  clearStatus();
  setProgress(0);
  mergeButton.textContent = `Combining 1 of ${sources.length}…`;
  const ext = outputExtension(sources);
  render();

  try {
    if (chosen !== 'pdf') {
      await combineTables(sources, ext);
      return;
    }
    const outcome = await merge(
      sources.map(({ file, password, allowPartial, rotation }) => ({ file, password, allowPartial, rotation })),
      ({ done, total }) => {
        setProgress(done / (total + 1)); // the last slice is writing the output
        mergeButton.textContent =
          done < total ? `Combining ${done + 1} of ${total}…` : 'Writing the PDF…';
      },
      pageSizeSelect.value as PageSize,
    );

    if (outcome.ok) {
      const name = toFilename(filename.value, 'pdf');
      deliver(
        outcome.blob,
        name,
        `Combined ${plural(sources.length, 'file')} into ${name} — ${plural(outcome.pageCount, 'page')}, ${formatBytes(outcome.blob.size)}. `,
      );
    } else {
      const culprit = sources[outcome.index]!;
      applyResult(culprit, { ok: false, ...outcome.problem });
      setStatus(
        `${culprit.file.name} couldn't be combined, so nothing was downloaded. It has been flagged in the list — combine again to continue without it.`,
        'error',
      );
    }
  } catch {
    setStatus(
      'Something went wrong while combining — the files may be too large for this device. Nothing was downloaded.',
      'error',
    );
  } finally {
    merging = false;
    setProgress(null);
    render();
  }
});

render();

// ── Offline and the installed app ─────────────────────────────────────────

const updateBar = $('update');
registerServiceWorker((apply) => {
  updateBar.hidden = false;
  // Never reload on our own: the person may be partway through a merge.
  $<HTMLButtonElement>('reload').addEventListener('click', apply, { once: true });
});
handleLaunchedFiles(addFiles);
void takeFiles(addFiles, (message) => setStatus(message));
