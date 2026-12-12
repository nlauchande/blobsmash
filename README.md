# blobsmash

Merge PDFs in your browser. Drop files in, drag them into order, download one
PDF. **Nothing gets uploaded** — there is no server to upload to.

**Use it:** https://nlauchande.github.io/blobsmash/

## How it stays private

blobsmash is a static page. Your files are read with the browser's File API
and merged by [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) running in a
Web Worker in the same tab. The merged PDF is handed straight back to you as a download.
Page thumbnails are drawn locally too, by
[pdf.js](https://mozilla.github.io/pdf.js/), which is only loaded once you add
a file.

You don't have to take that on trust:

- The built page ships a strict
  [Content-Security-Policy](vite.config.ts) (`connect-src 'self'`,
  `form-action 'none'`), so the browser itself refuses to let the page contact
  any other server.
- There are no analytics, fonts, or scripts loaded from third parties.
- Open your browser's network tab while merging: no requests are made.

## Awkward files

- **Password-protected PDFs** show a password field. Once unlocked they merge
  like any other file. PDFs that open freely but restrict editing or printing
  are unlocked automatically. Either way the merged PDF is *not* encrypted,
  and the page says so. The password stays in the tab's memory and is never
  stored.
- **Damaged PDFs** are never merged silently. A truncated download can parse
  "successfully" with pages missing, so blobsmash compares the pages that are
  really present, content included, against the count the file declares. If
  some survive you can choose to merge just those; otherwise the file is
  skipped.
- **Things that aren't PDFs**, and empty files, are flagged and skipped.

One file's problem never blocks the rest of the merge.

## Development

Requires Node 22.13 or newer.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run build` type-checks and writes the static site to `dist/`. It uses
relative asset paths, so the output can be served from any folder on any
static host.

The fonts, character maps and image decoders pdf.js needs are copied from
`node_modules` into `public/pdfjs/` by a small Vite plugin when you run `dev`
or `build`, so they are self-hosted rather than fetched from a CDN. That
folder is generated and git-ignored.

### Layout

| Path | What lives there |
| --- | --- |
| `src/pdf/core.ts` | Inspecting, decrypting and merging PDFs. Pure functions, unit tested. |
| `src/pdf/worker.ts`, `client.ts` | Runs the core in a Web Worker so the page stays responsive. |
| `src/pdf/preview.ts` | Page thumbnails via pdf.js, loaded on demand. |
| `src/ui/sortable.ts` | Pointer-based drag-to-reorder (mouse, touch and pen). |
| `src/main.ts` | The page: file list, reordering, merge and download. |
| `tests/` | Vitest unit tests, with encrypted fixtures made by an independent tool. |

### Why the `@cantoo/pdf-lib` fork

The original `pdf-lib` cannot decrypt: it either refuses encrypted files or,
with `ignoreEncryption`, copies the still-encrypted bytes and produces
garbage. [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) is a
maintained, API-compatible fork that adds real RC4 and AES decryption, which
is what makes unlocking possible without a server.

## Deployment

Pushes to `main` are built, tested and published to GitHub Pages by
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). One-time
setup: in the repository's **Settings → Pages**, set **Source** to
**GitHub Actions**.

## Known limits

- Document-level extras — bookmarks/outlines, and fillable form fields — are
  not carried into the merged file. Page content, links and annotations are.
- PDFs protected with a certificate rather than a password can't be opened.
- Everything is held in memory, so very large merges are bounded by what your
  device can spare.

## License

[MIT](LICENSE)
