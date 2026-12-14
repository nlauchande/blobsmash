/**
 * The demo video lives in `section#demo`, an overlay opened from the intro's
 * thumbnail. Without this code the overlay still opens through CSS `:target`;
 * with it, opening doesn't scroll the page, Escape and the back button close
 * it, focus is handled, and the video stops when it closes.
 */

/** The parts of `window` that say whether someone has been here before. */
export interface VisitorEnv {
  matchMedia: (query: string) => { matches: boolean };
  navigator: {
    standalone?: boolean;
    serviceWorker?: { controller: unknown };
  };
}

/**
 * True when the app is installed, or when the offline service worker already
 * serves the page, which only happens after an earlier visit in this browser.
 * Reads what the browser knows; stores nothing.
 */
export function isReturning(env: VisitorEnv): boolean {
  return (
    env.matchMedia('(display-mode: standalone)').matches ||
    env.navigator.standalone === true ||
    Boolean(env.navigator.serviceWorker?.controller)
  );
}

export function setUpDemo(): void {
  const overlay = document.querySelector<HTMLElement>('#demo');
  const video = overlay?.querySelector('video');
  const close = overlay?.querySelector<HTMLAnchorElement>('.demo__close');
  const thumb = document.querySelector<HTMLAnchorElement>('.demo-thumb');
  if (!overlay || !video || !close) return;

  if (thumb && isReturning(window as unknown as VisitorEnv)) thumb.classList.add('demo-thumb--compact');

  let opener: HTMLElement | null = null;
  const isOpen = () => overlay.classList.contains('demo--open');

  const show = () => {
    if (isOpen()) return;
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : thumb;
    overlay.classList.add('demo--open');
    document.documentElement.classList.add('demo-locked');
    close.focus({ preventScroll: true });
  };

  const hide = () => {
    if (!isOpen()) return;
    video.pause();
    overlay.classList.remove('demo--open');
    document.documentElement.classList.remove('demo-locked');
    (opener ?? thumb)?.focus({ preventScroll: true });
  };

  /** Close by moving history, so the back button and the close button agree. */
  const dismiss = () => {
    if ((history.state as { demo?: boolean } | null)?.demo) {
      history.back();
    } else {
      history.replaceState(history.state, '', location.pathname + location.search);
      hide();
    }
  };

  document.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest?.('a[href="#demo"]');
    if (!link) return;
    event.preventDefault();
    if (!isOpen()) history.pushState({ demo: true }, '', '#demo');
    show();
  });

  close.addEventListener('click', (event) => {
    event.preventDefault();
    dismiss();
  });

  // A click on the dimmed area, not on the video or the close link.
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) dismiss();
  });

  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
    } else if (event.key === 'Tab') {
      // Keep focus inside: the close link and the video are the only stops.
      const first = close;
      const last = video;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  const sync = () => (location.hash === '#demo' ? show() : hide());
  window.addEventListener('popstate', sync);
  window.addEventListener('hashchange', sync);
  sync();
}
