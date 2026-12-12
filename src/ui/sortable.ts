export interface SortableOptions {
  /** Matches the direct children of the list that can be reordered. */
  item: string;
  /** Matches the element inside an item that starts a drag. */
  handle: string;
  onMove: (from: number, to: number) => void;
}

const EDGE = 72; // px from the viewport edge where auto-scroll kicks in
const MAX_SCROLL_SPEED = 14; // px per frame

/**
 * Pointer-driven vertical reordering. Works the same for mouse, touch and
 * pen, which native HTML drag-and-drop does not. Keyboard reordering is the
 * caller's job; this only handles the dragging.
 */
export function makeSortable(list: HTMLElement, options: SortableOptions): void {
  let dragging = false;

  list.addEventListener('pointerdown', (event) => {
    if (dragging || event.button !== 0 || !(event.target instanceof Element)) return;
    const handle = event.target.closest<HTMLElement>(options.handle);
    const dragged = handle?.closest<HTMLElement>(options.item);
    if (!handle || !dragged || dragged.parentElement !== list) return;

    const items = [...list.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.matches(options.item),
    );
    const from = items.indexOf(dragged);
    if (items.length < 2 || from < 0) return;

    event.preventDefault(); // no text selection, no native drag
    handle.setPointerCapture(event.pointerId);
    dragging = true;

    // Everything is measured in document coordinates so the maths survives
    // the page scrolling mid-drag.
    const docY = (clientY: number) => clientY + window.scrollY;
    const rects = items.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: docY(r.top), bottom: docY(r.bottom), center: docY(r.top + r.height / 2) };
    });
    const own = rects[from]!;
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const shift = own.bottom - own.top + gap;
    const minDelta = rects[0]!.top - own.top;
    const maxDelta = rects[rects.length - 1]!.bottom - own.bottom;
    const startY = docY(event.clientY);

    let clientY = event.clientY;
    let to = from;
    let frame = 0;

    list.classList.add('is-sorting');
    dragged.classList.add('is-dragging');
    document.documentElement.classList.add('is-sorting');

    const update = () => {
      const delta = Math.max(minDelta, Math.min(maxDelta, docY(clientY) - startY));
      dragged.style.transform = `translateY(${delta}px)`;
      to = from;
      items.forEach((el, i) => {
        if (i === from) return;
        let offset = 0;
        if (i < from && own.top + delta < rects[i]!.center) {
          offset = shift;
          to = Math.min(to, i);
        } else if (i > from && own.bottom + delta > rects[i]!.center) {
          offset = -shift;
          to = Math.max(to, i);
        }
        el.style.transform = offset ? `translateY(${offset}px)` : '';
      });
    };

    const tick = () => {
      const fromBottom = window.innerHeight - clientY;
      let speed = 0;
      if (clientY < EDGE) speed = -MAX_SCROLL_SPEED * (1 - Math.max(clientY, 0) / EDGE);
      else if (fromBottom < EDGE) speed = MAX_SCROLL_SPEED * (1 - Math.max(fromBottom, 0) / EDGE);
      if (speed) {
        window.scrollBy(0, speed);
        update();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    const finish = (commit: boolean) => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);

      const droppedAt = dragged.getBoundingClientRect().top;
      list.classList.remove('is-sorting');
      document.documentElement.classList.remove('is-sorting');
      for (const el of items) el.style.transform = '';
      if (commit && to !== from) options.onMove(from, to);

      // Glide the dropped item from where it was released into its slot.
      const settle = droppedAt - dragged.getBoundingClientRect().top;
      const done = () => {
        dragged.classList.remove('is-dragging', 'is-settling');
        dragged.style.transform = '';
      };
      if (Math.abs(settle) < 1) {
        done();
      } else {
        dragged.style.transform = `translateY(${settle}px)`;
        void dragged.offsetHeight; // commit the start position before animating
        dragged.classList.add('is-settling');
        dragged.style.transform = '';
        dragged.addEventListener('transitionend', done, { once: true });
        setTimeout(done, 300); // in case the transition never runs
      }
      dragging = false;
    };

    const onMove = (e: PointerEvent) => {
      clientY = e.clientY;
      update();
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
  });
}
