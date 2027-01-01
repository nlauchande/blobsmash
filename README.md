# blobsmash

Merge PDFs, photos and scans, CSVs and Excel workbooks in your browser. Drop files in, drag them
into order, download one file. **Nothing gets uploaded** — there is no server
to upload to.

First pick what you're combining, then add the files:

| You pick | You get |
| --- | --- |
| Files (PDFs and JPEG, PNG or HEIC images) | One PDF, pages in the order of the list. Each image becomes one page, A4 or the image's own size, and can be turned a quarter at a time. |
| CSVs | One CSV with a single header row. If the files' headers differ, columns are lined up by name and missing cells left blank. |
| Excel (.xlsx, .xlsm) | One workbook with every sheet of every file |

Only files of the kind you picked are added; anything else is turned away
with a note. A link such as `blobsmash.com/#csv` opens with CSVs picked.

**Use it:** https://blobsmash.com. After your first visit it works offline,
and you can install it as an app from your browser's menu. The intro's thumbnail
opens a 51-second narrated demo (`public/demo/`, `src/ui/demo.ts`) in an overlay;
returning or installed visitors get a one-line link instead. The video streams
on play and isn't kept for offline use. Predict a column is optional: its files
are downloaded, and kept for offline use, only once someone opens it.

**New to blobsmash?** [The user guides](https://blobsmash.com/help.html) walk through every tool, with
sample files and short clips. Their text is in [`docs/help/`](docs/help/); the build turns it into pages.

## Architecture

blobsmash is a static page with no backend. Three rules shape it.

**Privacy-preserving.** No uploads, accounts, cookies or analytics, and your
files are never stored. There is no server that could receive a file: GitHub
Pages only hands out the page's own HTML, CSS and JavaScript.

**Local processing.** Files are read with the browser's File API and merged
by [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) in a Web Worker in the
same tab. Spreadsheets have a worker of their own: CSV parsing and the .xlsx
reader and writer are in [`src/table/`](src/table/), with
[fflate](https://github.com/101arrowz/fflate) for the zip format that .xlsx
files use. Page thumbnails are drawn locally by
[pdf.js](https://mozilla.github.io/pdf.js/), loaded only once you add a file.
Passwords for protected PDFs are held in memory and never stored. The merged
PDF is handed straight back as a download.

**Works offline.** A service worker ([`src/sw.ts`](src/sw.ts)) saves a copy of
the site's own files (code, pdf.js fonts, character maps and decoders, about
6 MB) in the browser on the first visit, then serves the site from that copy.
It only ever reads this site's files. A file dropped on the home page passes
through its memory on the way to the tool you choose, and is never stored
([`src/handover.ts`](src/handover.ts)). A web app manifest
makes it installable, and the installed app can open PDFs from your file
manager on Chromium desktop browsers. When a new version is deployed, the page
offers a reload instead of interrupting you.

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
- **Workbooks** keep each cell's value, dates and times, column widths and
  merged cells. Fonts, colours, charts and other formatting are not copied,
  and a formula cell keeps the result Excel last calculated for it rather
  than the formula. Old binary `.xls` files and password-protected workbooks
  can't be opened here; save them as an unprotected `.xlsx` first.
- **CSVs** may use commas, semicolons, tabs or pipes; the combined file uses
  the first file's separator. Text that isn't valid UTF-8 is read as
  Windows-1252, as older Excel exports are.
- **Anything else**, and empty files, are flagged and skipped.

One file's problem never blocks the rest of the merge.

## Predict a column

[`learn.html`](https://blobsmash.com/learn.html) trains a model on a CSV, Excel, Parquet or JSON
file without code. Pick a column; it suggests predicting a category or a number, leaves out
columns that can't help, and shows how good the guesses are on rows it kept aside, next to a
simple guess. Then it fills in that column for a second file.

A trained model can be saved as a `.blobsmash` file and opened later, without training again. It is
plain JSON and holds no rows, but it does hold the column names, category values and number limits
the model uses; the page lists those values before you save.

The models (boosted decision trees and straight-line models) are plain TypeScript in
[`src/learn/`](src/learn/), run in a Web Worker, and add no dependency. How they compare with
scikit-learn is in [`changes/0011-local-ml/spec.md`](changes/0011-local-ml/spec.md).

## Find odd rows

[`odd.html`](https://blobsmash.com/odd.html) lists the rows of a file that are worth a look, each with
a reason: "“amount” is 4200. Rows like this are usually around 420." It guesses every column from
the others with the same trees as Predict a column, and ranks the rows by their worst miss. It finds
wrong numbers better than wrong categories; the trials are in
[`changes/0022-odd-rows/plan.md`](changes/0022-odd-rows/plan.md).

Both tools are optional: nothing of them is downloaded until someone opens one.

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

`npm run build` also writes `dist/sw.js`, the service worker, with a list of
every built file and a version hash baked in by
[`tools/pwa.ts`](tools/pwa.ts). The worker is only registered in production
builds, so the dev server keeps hot reload. To try offline mode, run
`npm run build && npm run preview`, load the page once, then stop the server
and reload.

### Layout

| Path | What lives there |
| --- | --- |
| `src/pdf/core.ts` | Inspecting, decrypting and merging PDFs. Pure functions, unit tested. |
| `src/pdf/worker.ts`, `client.ts` | Runs the core in a Web Worker so the page stays responsive. |
| `src/pdf/preview.ts` | Page thumbnails via pdf.js, loaded on demand. |
| `src/ui/sortable.ts` | Pointer-based drag-to-reorder (mouse, touch and pen). |
| `src/main.ts` | The page: file list, reordering, merge and download. |
| `src/home.ts`, `src/fits.ts`, `src/handover.ts` | The home page: which tasks fit a dropped file, and passing it to the one chosen. |
| `src/sw.ts`, `src/pwa.ts` | Offline support: the service worker, and registering it and offering updates. |
| `tools/pwa.ts` | Vite plugin that builds the service worker and its list of files to cache. |
| `tools/help.ts`, `docs/help/`, `public/help/` | The help pages: the plugin that makes them, their text and sample files, and the clips. After a change to the look, record the clips again with `changes/0025-help-pages/clips.mjs`. |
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

## How we work

From change `0000-repo-init` on, every change goes through intent, spec, plan, build and
review, with gates in CI. This follows the
[AI-native SDLC template](https://github.com/vibeops-central/ai-native-sdlc-template).

- [`docs/sdlc.md`](docs/sdlc.md): how the process works
- [`AGENTS.md`](AGENTS.md): the rules every coding agent follows
- [`REVIEW.md`](REVIEW.md): how changes are reviewed

```bash
python scripts/gate.py new <slug>   # start a change
python scripts/gate.py check        # the SDLC gates (what CI runs)
python scripts/gate.py test         # acceptance tests of approved changes
npm test                            # unit tests
```

## License

[MIT](LICENSE)
