// The help pages (made by tools/help.ts). They read without JavaScript; this adds their styles,
// offline support, and a line in place of a clip that can't load.
import './style.css';
import './help.css';
import { registerServiceWorker } from './pwa';

registerServiceWorker(() => {});

for (const source of document.querySelectorAll('.hp__clip source')) {
  source.addEventListener('error', () => {
    const caption = source.closest('figure')!.querySelector('figcaption')!;
    caption.setAttribute('role', 'status');
    caption.textContent = 'This clip needs a connection. The steps are written below.';
  });
}
