/**
 * Keeps a copy of the whole site in the browser so blobsmash works offline
 * after the first visit. Built to sw.js by tools/pwa.ts, which prepends the
 * PRECACHE list. It only ever reads from this site's own origin. Files you
 * open in a tool never reach it. Files dropped on the home page do: it holds
 * them in memory until the tool you choose takes them, and stores nothing.
 *
 * This file is a classic script (no imports or exports), as service workers
 * are most widely supported that way.
 */

declare const PRECACHE: { version: string; files: string[] };

const worker = self as unknown as ServiceWorkerGlobalScope;
const PREFIX = 'blobsmash-';
const CACHE = PREFIX + PRECACHE.version;
const scoped = (path: string) => new URL(path, worker.registration.scope).href;

worker.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // `reload` skips the HTTP cache, so a deploy never mixes old and new files.
      cache.addAll(PRECACHE.files.map((path) => new Request(scoped(path), { cache: 'reload' }))),
    ),
  );
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => worker.clients.claim()),
  );
});

/** Files on their way from the home page to a tool (src/handover.ts), and how to stop waiting for it. */
const held = new Map<string, { files: File[]; forget: () => void }>();
const HOLD_MS = 60_000;

worker.addEventListener('message', (event) => {
  const { data } = event;
  const [port] = event.ports;
  // The page asks for this when the person chooses to load a new version.
  if (data === 'skip-waiting') void worker.skipWaiting();
  else if (data?.hold) {
    held.get(data.hold)?.forget();
    // Waiting keeps the browser from stopping the worker while it has the files.
    event.waitUntil(
      new Promise<void>((resolve) => {
        const forget = () => {
          clearTimeout(timer);
          held.delete(data.hold);
          resolve();
        };
        const timer = setTimeout(forget, HOLD_MS);
        held.set(data.hold, { files: data.files, forget });
      }),
    );
    port?.postMessage(true);
  } else if (data?.take) {
    const found = held.get(data.take);
    found?.forget();
    port?.postMessage(found?.files);
  }
});

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== worker.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // ignoreVary: a module script carries an Origin header the install request didn't.
      const options = { ignoreSearch: true, ignoreVary: true };
      // A page we have (such as filter.html) is served as itself; any other
      // page inside the scope falls back to the home page.
      const hit =
        (await cache.match(request, options)) ??
        (request.mode === 'navigate' ? await cache.match(scoped('./'), options) : undefined);
      if (hit) return hit;
      const response = await fetch(request);
      // Big engines skipped at install are kept the first time a tool uses them.
      if (response.ok && /\.wasm$/i.test(new URL(request.url).pathname)) await cache.put(request, response.clone());
      return response;
    })(),
  );
});
