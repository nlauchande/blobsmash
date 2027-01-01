/**
 * Offline support and the installed app. The service worker (src/sw.ts) is
 * registered only in production builds, so the dev server keeps hot reload.
 */

/** Calls `onUpdate` with a function that loads the new version, when a deploy is waiting. */
export function registerServiceWorker(onUpdate: (apply: () => void) => void): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  // Reload only once the person has asked for the new version. The first
  // install also changes the controller, and must not reload the page.
  let requested = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!requested) return;
    requested = false;
    location.reload();
  });

  const offer = (waiting: ServiceWorker) =>
    onUpdate(() => {
      requested = true;
      waiting.postMessage('skip-waiting');
    });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      // No controller means this is the first install, not an update.
      if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const incoming = registration.installing;
        incoming?.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && navigator.serviceWorker.controller) offer(incoming);
        });
      });
    } catch {
      // Offline support is a bonus; the page works without it.
    }
  });
}

/** Keeps an optional tool's files for offline use. Called by the tool's own page, so only people who open it download it. */
export function keepForOffline(page: string): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.ready.then(({ active }) => active?.postMessage({ keep: page }));
}

interface LaunchParams {
  files: FileSystemFileHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/** PDFs opened with the installed app from the file manager (Chromium desktop). */
export function handleLaunchedFiles(add: (files: File[]) => void): void {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer(async ({ files }) => {
    if (files.length > 0) add(await Promise.all(files.map((handle) => handle.getFile())));
  });
}
