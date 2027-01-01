// The home page: a list of tasks. It starts only the demo overlay, the service worker and the
// drop, which shows the tasks that fit a file. Each task's code loads on its own page.
import './style.css';
import { tasksFor, type Task } from './fits';
import { plural } from './format';
import { holdFiles, linkWithFiles } from './handover';
import { registerServiceWorker } from './pwa';
import { setUpDemo } from './ui/demo';

const KIND_HASHES = ['#pdf', '#csv', '#excel'];

/** Where an old home-page link such as blobsmash.com/#csv now lives, or null. */
export function oldKindLink(hash: string): string | null {
  return KIND_HASHES.includes(hash) ? `./combine.html${hash}` : null;
}

/** What the page says about dropped files. */
export function describeDrop(files: { name: string }[], tasks: number): { name: string; rest: string } {
  const one = files.length === 1;
  const name = one ? files[0]!.name : plural(files.length, 'file');
  if (tasks === 0) return { name, rest: one ? ' can’t be opened by any task here.' : ' can’t be opened together by any task here.' };
  return { name, rest: ` ${one ? 'opens' : 'open'} with ${tasks === 1 ? 'this' : 'these'}` };
}

const PAGES: Record<Task, string> = { find: './filter.html', match: './match.html', predict: './learn.html', combine: './combine.html' };
/** Find odd rows opens the same files as Predict a column. */
const ROWS: [Task, string][] = [...(Object.entries(PAGES) as [Task, string][]), ['predict', './odd.html']];

/** Dropping files on the page leaves only the tasks that fit, and the one chosen opens with them. */
function setUpDrop(): void {
  const $ = (id: string) => document.getElementById(id)!;
  const [overlay, got, line, clear, hint] = ['overlay', 'got', 'got-text', 'got-clear', 'drop-hint'].map($) as HTMLElement[];
  const hintText = hint!.textContent;
  const links = ROWS.map(([task, page]) => ({ task, page, link: document.querySelector<HTMLAnchorElement>(`.tasks a[href="${page}"]`)! }));
  let files: File[] = [];

  const show = (next: File[], said?: { name: string; rest: string }) => {
    files = next;
    const tasks = tasksFor(files);
    for (const { task, page, link } of links) {
      link.closest('li')!.hidden = tasks.length > 0 && !tasks.includes(task);
      link.setAttribute('href', tasks.includes(task) ? linkWithFiles(page) : page);
    }
    const { name, rest } = said ?? describeDrop(files, tasks.length);
    line!.replaceChildren(Object.assign(document.createElement('b'), { textContent: name }), rest);
    got!.hidden = !said && files.length === 0;
    hint!.textContent = tasks.length > 0 ? `${files.length === 1 ? 'The file hasn’t been read yet, and it stays' : 'The files haven’t been read yet, and they stay'} on this computer.` : hintText;
  };

  clear!.addEventListener('click', () => {
    show([]);
    links[0]!.link.focus();
  });

  for (const { link } of links) {
    const open = async (event: MouseEvent) => {
      if (files.length === 0 || event.button > 1) return;
      // With a key or the middle button the tool opens in its own tab, and this page stays.
      const here = event.button === 0 && !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey);
      if (here) event.preventDefault();
      await holdFiles(link.href, files);
      if (here) location.href = link.href;
    };
    link.addEventListener('click', (event) => void open(event));
    link.addEventListener('auxclick', (event) => void open(event));
  }

  // Counts how deep the pointer is, as moving over a child also leaves its parent.
  let depth = 0;
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
  window.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    depth++;
    overlay!.hidden = false;
  });
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) overlay!.hidden = true;
  });
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    depth = 0;
    overlay!.hidden = true;
    const dropped = [...(event.dataTransfer?.files ?? [])];
    if (dropped.length === 0) return;
    const folder = [...event.dataTransfer!.items].map((item) => item.webkitGetAsEntry?.()).find((entry) => entry?.isDirectory);
    if (folder) show([], { name: folder.name, rest: ' is a folder. Drop the files inside it instead.' });
    else show(dropped);
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const moved = oldKindLink(location.hash);
  if (moved) location.replace(moved);

  setUpDemo();

  setUpDrop();

  const updateBar = document.getElementById('update');
  registerServiceWorker((apply) => {
    if (!updateBar) return apply();
    updateBar.hidden = false;
    document.getElementById('reload')?.addEventListener('click', apply, { once: true });
  });
}
