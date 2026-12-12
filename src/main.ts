import './style.css';
import { formatBytes, plural, toPdfFilename } from './format';
import { inspect, merge } from './pdf/client';
import { icons } from './ui/icons';
import { makeSortable } from './ui/sortable';

interface Item {
  id: string;
  file: File;
  status: 'checking' | 'ready' | 'error';
  pageCount?: number;
  error?: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const dropZone = $('drop');
const picker = $<HTMLInputElement>('picker');
const chooseButton = $<HTMLButtonElement>('choose');
const dropHint = dropZone.querySelector<HTMLElement>('.drop__hint')!;
const queue = $('queue');
const summary = $('summary');
const clearButton = $<HTMLButtonElement>('clear');
const list = $<HTMLOListElement>('files');
const actions = $<HTMLFormElement>('actions');
const filename = $<HTMLInputElement>('filename');
const mergeButton = $<HTMLButtonElement>('merge');
const progress = $('progress');
const status = $('status');
const announcer = $('announcer');
const overlay = $('overlay');

let items: Item[] = [];
let merging = false;
let downloadUrl: string | undefined;
const rows = new Map<string, HTMLLIElement>();

// ── Adding files ───────────────────────────────────────────────────────────

function addFiles(files: Iterable<File>): void {
  const added: Item[] = [...files].map((file) => ({
    id: crypto.randomUUID(),
    file,
    status: 'checking',
  }));
  if (added.length === 0) return;
  items.push(...added);
  clearStatus();
  render();
  for (const item of added) void check(item);
}

async function check(item: Item): Promise<void> {
  try {
    const result = await inspect(item.file);
    if (result.ok) {
      item.status = 'ready';
      item.pageCount = result.pageCount;
    } else {
      item.status = 'error';
      item.error = result.message;
    }
  } catch {
    item.status = 'error';
    item.error = "Couldn't read this file.";
  }
  if (items.includes(item)) render();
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
  if (files.length === 0) setStatus("Folders can't be added — drop the PDF files themselves.", 'error');
  addFiles(files);
});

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
    <div class="file__thumb"></div>
    <div class="file__body">
      <p class="file__name"></p>
      <p class="file__meta"></p>
    </div>
    <div class="file__tools">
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
  const grip = row.querySelector<HTMLElement>('.file__grip')!;
  grip.setAttribute('aria-label', `Reorder ${item.file.name}`);
  grip.title = 'Drag to reorder, or press the arrow keys';
  return row;
}

function updateRow(row: HTMLLIElement, item: Item, index: number): void {
  row.dataset.status = item.status;
  row.querySelector('.file__index')!.textContent = String(index + 1);
  row.querySelector('.file__thumb')!.innerHTML = item.status === 'error' ? icons.alert : icons.doc;

  const size = formatBytes(item.file.size);
  const meta = row.querySelector<HTMLElement>('.file__meta')!;
  if (item.status === 'checking') meta.textContent = `Reading… · ${size}`;
  else if (item.status === 'ready') meta.textContent = `${plural(item.pageCount ?? 0, 'page')} · ${size}`;
  else meta.textContent = `${item.error} It will be skipped.`;

  row.querySelector<HTMLButtonElement>('[data-action="up"]')!.disabled = merging || index === 0;
  row.querySelector<HTMLButtonElement>('[data-action="down"]')!.disabled =
    merging || index === items.length - 1;
  row.querySelector<HTMLButtonElement>('[data-action="remove"]')!.disabled = merging;
  row.querySelector<HTMLButtonElement>('.file__grip')!.disabled = merging || items.length < 2;
}

function render(): void {
  const live = new Set(items.map((item) => item.id));
  for (const [id, row] of rows) {
    if (live.has(id)) continue;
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
  const checking = items.some((item) => item.status === 'checking');
  const skipped = items.filter((item) => item.status === 'error').length;
  const pages = ready.reduce((sum, item) => sum + (item.pageCount ?? 0), 0);

  const empty = items.length === 0;
  queue.hidden = empty;
  dropZone.classList.toggle('drop--compact', !empty);
  chooseButton.textContent = empty ? 'Choose PDFs' : 'Add more PDFs';
  chooseButton.classList.toggle('btn--primary', empty);
  chooseButton.disabled = merging;
  dropHint.textContent = empty ? 'or drop them anywhere on this page' : 'or drop them anywhere';
  clearButton.disabled = merging;
  filename.disabled = merging;

  summary.textContent = [
    plural(items.length, 'file'),
    pages > 0 ? plural(pages, 'page') : '',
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
    mergeButton.textContent = 'Add at least 2 PDFs';
  } else {
    mergeButton.textContent = `Merge ${ready.length} PDFs & download`;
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

actions.addEventListener('submit', async (event) => {
  event.preventDefault();
  const sources = items.filter((item) => item.status === 'ready');
  if (merging || sources.length < 2) return;

  merging = true;
  clearStatus();
  setProgress(0);
  mergeButton.textContent = `Merging 1 of ${sources.length}…`;
  render();

  try {
    const outcome = await merge(
      sources.map((item) => item.file),
      ({ done, total }) => {
        setProgress(done / (total + 1)); // the last slice is writing the output
        mergeButton.textContent =
          done < total ? `Merging ${done + 1} of ${total}…` : 'Writing the merged PDF…';
      },
    );

    if (outcome.ok) {
      const name = toPdfFilename(filename.value);
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      downloadUrl = URL.createObjectURL(outcome.blob);
      download(downloadUrl, name);

      setStatus(
        `Merged ${plural(sources.length, 'file')} into ${name} — ${plural(outcome.pageCount, 'page')}, ${formatBytes(outcome.blob.size)}. `,
        'success',
      );
      const again = document.createElement('a');
      again.href = downloadUrl;
      again.download = name;
      again.textContent = 'Download again';
      status.append(again);
    } else {
      const culprit = sources[outcome.index]!;
      culprit.status = 'error';
      culprit.error = outcome.message;
      setStatus(
        `${culprit.file.name} couldn't be merged, so nothing was downloaded. It's now marked to be skipped — merge again to continue without it.`,
        'error',
      );
    }
  } catch {
    setStatus(
      'Something went wrong while merging — the files may be too large for this device. Nothing was downloaded.',
      'error',
    );
  } finally {
    merging = false;
    setProgress(null);
    render();
  }
});

render();
