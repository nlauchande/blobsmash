import type * as PdfJs from 'pdfjs-dist';

/**
 * Page previews, rendered with pdf.js. Entirely optional: merging never
 * depends on it, and the library is only downloaded once the first PDF has
 * been added.
 */
export interface Preview {
  pageCount: number;
  /** Draw a page into `canvas`, scaled to fit inside `box` (CSS pixels). */
  renderPage(pageNumber: number, canvas: HTMLCanvasElement, box: Box): Promise<void>;
  close(): void;
}

export interface Box {
  width: number;
  height: number;
}

// pdf.js fetches these on demand for PDFs that need them (non-embedded
// fonts, CJK character maps, JPEG 2000 / JBIG2 scans). They are copied out
// of the npm package at build time, so they come from this site too.
const assetUrl = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href;

let library: Promise<typeof PdfJs> | undefined;

function loadLibrary(): Promise<typeof PdfJs> {
  library ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  });
  library.catch(() => (library = undefined)); // e.g. offline; allow a retry
  return library;
}

// Rasterising happens on the main thread, so pages are drawn one at a time
// to keep each pause short.
let renderQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = renderQueue.then(job, job);
  renderQueue = run.catch(() => undefined);
  return run;
}

export async function openPreview(file: Blob, password?: string): Promise<Preview> {
  const pdfjs = await loadLibrary();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    password,
    cMapUrl: assetUrl('cmaps'),
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    iccUrl: assetUrl('iccs'),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  const doc = await task.promise;
  let closed = false;

  return {
    pageCount: doc.numPages,
    renderPage: (pageNumber, canvas, box) =>
      enqueue(async () => {
        if (closed) throw new Error('Preview was closed.');
        const page = await doc.getPage(pageNumber);
        const natural = page.getViewport({ scale: 1 });
        const fit = Math.min(box.width / natural.width, box.height / natural.height);
        const density = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: fit * density });
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        canvas.style.width = `${Math.round(natural.width * fit)}px`;
        canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
        try {
          await page.render({ canvas, viewport }).promise;
        } finally {
          page.cleanup();
        }
      }),
    close() {
      closed = true;
      void task.destroy();
    },
  };
}
