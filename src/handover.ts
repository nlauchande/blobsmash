/**
 * Passes files dropped on the home page to the tool that opens next. A link can't carry a file, so this
 * site's own service worker (sw.ts) holds them in memory for that moment. Nothing is stored or uploaded, and
 * the link holds only a random number.
 */
const PARAM = 'files';
const PATIENCE = 2000;

/** Asks the service worker, which answers on its own port. Undefined if there is no worker or no answer. */
function ask<T>(message: object): Promise<T | undefined> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const done = (answer?: T) => {
      clearTimeout(timer);
      port1.close();
      resolve(answer);
    };
    const timer = setTimeout(done, PATIENCE);
    port1.onmessage = ({ data }) => done(data as T);
    worker.postMessage(message, [port2]);
  });
}

/** The address of a tool that will open these files. Every drop needs its own. */
export const linkWithFiles = (page: string) => `${page}?${PARAM}=${crypto.randomUUID()}`;

/** Holds the files for the tool at `link`. Settles once the worker has them, or can't take them. */
export async function holdFiles(link: string, files: File[]): Promise<void> {
  await ask({ hold: new URL(link, location.href).searchParams.get(PARAM), files });
}

/** On a tool page: opens the files it was given, or calls `missing` if they didn't come along. */
export async function takeFiles(open: (files: File[]) => void, missing: (message: string) => void): Promise<void> {
  const url = new URL(location.href);
  const id = url.searchParams.get(PARAM);
  if (!id) return;
  url.searchParams.delete(PARAM);
  history.replaceState(history.state, '', url);
  const files = await ask<File[]>({ take: id });
  if (files?.length) open(files);
  else missing('This browser couldn’t pass your file on from the home page. Choose it again here.');
}
