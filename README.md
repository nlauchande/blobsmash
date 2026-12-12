# blobsmash

Merge PDFs in your browser. Drop files in, drag them into order, download one
PDF. **Nothing gets uploaded** — there is no server to upload to.

**Use it:** https://nlauchande.github.io/blobsmash/

## Architecture

blobsmash is a static page with no backend. Three rules shape it.

**Privacy-preserving.** No uploads, accounts, cookies, storage or analytics.
There is no server that could receive a file: GitHub Pages only hands out the
page's own HTML, CSS and JavaScript.

**Local processing.** Files are read with the browser's File API and merged
by [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) in a Web Worker in the
same tab. Page thumbnails are drawn locally by
[pdf.js](https://mozilla.github.io/pdf.js/), loaded only once you add a file.
Passwords for protected PDFs are held in memory and never stored. The merged
PDF is handed straight back as a download.

**Zero tokens.** No AI model, no API keys, no sign-in or session tokens, no
usage credits. Nothing is sent to a third party to be processed, so there is
nothing to meter, bill or leak.

You don't have to take that on trust:

- The built page ships a strict
  [Content-Security-Policy](vite.config.ts) (`connect-src 'self'`,
  `form-action 'none'`), so the browser itself refuses to let the page contact
  any other server.
- No fonts, scripts or styles are loaded from third parties.
- Open your browser's network tab while merging: the only requests are for
  the site's own code, and your files never appear.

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

## Use it as a library

The merge engine is also on npm, without the page around it. It works on
bytes, so it runs in Node (22.13 or newer) as well as in a browser or worker.

```bash
npm install blobsmash
```

```js
import { readFile, writeFile } from 'node:fs/promises';
import { mergePdfs, MergeSourceError } from 'blobsmash';

try {
  const { bytes, pageCount } = await mergePdfs([
    { read: () => readFile('a.pdf') },
    { read: () => readFile('b.pdf'), password: 'secret' },
  ]);
  await writeFile('merged.pdf', bytes);
  console.log(`Merged ${pageCount} pages`);
} catch (error) {
  if (!(error instanceof MergeSourceError)) throw error;
  // error.index is the file that stopped the merge; error.problem.reason is
  // 'locked', 'wrong-password', 'damaged', 'not-pdf', and so on.
  console.error(error.index, error.problem);
}
```

`inspectPdf(bytes, options)` checks one file without merging it and returns
its page count or the problem. Pass `allowPartial: true` to accept the
surviving pages of a damaged file. The API is 0.x and may still change.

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
