// The home page: a list of tasks. It starts only the demo overlay and the
// service worker; each task's code loads on its own page.
import './style.css';
import { registerServiceWorker } from './pwa';
import { setUpDemo } from './ui/demo';

const KIND_HASHES = ['#pdf', '#csv', '#excel'];

/** Where an old home-page link such as blobsmash.com/#csv now lives, or null. */
export function oldKindLink(hash: string): string | null {
  return KIND_HASHES.includes(hash) ? `./combine.html${hash}` : null;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const moved = oldKindLink(location.hash);
  if (moved) location.replace(moved);

  setUpDemo();

  // Files dropped here have no task yet: keep the browser from opening them in place of the page.
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => event.preventDefault());

  const updateBar = document.getElementById('update');
  registerServiceWorker((apply) => {
    if (!updateBar) return apply();
    updateBar.hidden = false;
    document.getElementById('reload')?.addEventListener('click', apply, { once: true });
  });
}
