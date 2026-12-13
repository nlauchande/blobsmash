# Plan: 0002-files-into-one-pdf

Small steps, in this order. Each step keeps `npm test` green.

1. **`src/kinds.ts`:** JPEG, PNG and HEIC (by extension and type) belong to the `pdf` kind;
   `KIND_NAMES.pdf` is "files"; add `combineLabel(kind, count)`. Update `tests/kinds.test.ts`
   only where it named the old wording.
2. **`src/files.ts` (new):** `naturalCompare`, `numberingGaps`, `isLowResolution`. Pure
   functions, no DOM.
3. **`src/pdf/core.ts`:** tell JPEG, PNG and HEIC from their first bytes; read a JPEG's size
   and EXIF orientation and a PNG's size; `inspectPdf` answers for images with `image`, and
   `heic-unsupported` for HEIC. `mergePdfs` takes `{ pageSize }` and a source's `rotation`,
   and places each image on one page with a single transform (EXIF flip and turn, then the
   person's turn, then scale and centre).
4. **`src/pdf/protocol.ts`, `worker.ts`, `client.ts`:** pass `rotation` and `pageSize`
   through. The worker turns HEIC into JPEG with the browser's own decoder
   (`createImageBitmap` and `OffscreenCanvas`) where it can, before the core sees it.
5. **`index.html`, `src/main.ts`, `src/ui/icons.ts`, `src/style.css`:** the Files tile; batches
   sorted by `naturalCompare`; the gap warning under the list header; image rows with a
   thumbnail drawn from `createImageBitmap`, "1 page", a low-quality badge and a rotate button;
   a Page size select in the action bar; `combineLabel` on the button; wording for image
   problems.
6. **`README.md`:** the table and intro mention images.
7. Run `python scripts/gate.py check`, `python scripts/gate.py test`, `npm test`,
   `npm run build` and `python -m pytest tests/sdlc`.

No new dependencies and no new runtime files: the image code is in the existing worker
bundle, which the service worker already precaches. The Content-Security-Policy is
unchanged; thumbnails are drawn on canvases.
