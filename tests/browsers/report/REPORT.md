# Do Filter, Match and Combine work in Firefox and Safari's engine?

<!-- Written by run.mjs from results.json, lib/known.mjs and NOTES.md. Edit those, not this file. -->

Run on 2026-12-23 against the built site at commit `db86f27`, on Linux 6.18.44, 4 CPU cores, 16 GB RAM. The checks behind a break ran at least 1 times in every browser, Chromium included; every other check at least 1. Each cell says how many runs it stands on.

**In short.** Filter, Match and Combine all work in current Firefox and in current WebKit, Safari's
engine: every file type, every goal, every download, 1,000,000 rows, offline. The breaks are at the
edges. PDF previews are missing in browsers older than about a year. Firefox has one cosmetic slip
after a reload. Two offline gaps turned up in the first minutes of a first visit, in every browser,
Chromium too.

**This isn't Safari.** Playwright's WebKit is Safari's engine built for Linux, without Apple's
media, HEIC, memory limits or download screens. Its Firefox is a patched Firefox. A pass here means that the
engine runs the site correctly; it doesn't mean that an iPhone does. See the list of checks by hand at the end.

## The browsers

|  | Version | From Playwright | Works | Known break | Not testable | Broken or mixed |
| --- | --- | --- | --- | --- | --- | --- |
| Chromium (control) | 159.0.8154.112 | 1.63.0 | 61 | 2 | 0 | 0 |
| Firefox | 155.0 | 1.63.0 | 60 | 3 | 0 | 0 |
| WebKit | 26.6 | 1.63.0 | 61 | 2 | 0 | 0 |
| Firefox, older | 128.0 | 1.46.1 | 57 | 6 | 0 | 0 |
| WebKit, older | 18.0 | 1.46.1 | 56 | 4 | 1 | 2 |

## Every check in every browser

### Filter

| Check | Chromium (control) 159.0.8154.112 | Firefox 155.0 | WebKit 26.6 | Firefox, older 128.0 | WebKit, older 18.0 |
| --- | --- | --- | --- | --- | --- |
| open .csv, five kinds of condition, preview and CSV | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| open .parquet, five kinds of condition, preview and CSV | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| open .json, five kinds of condition, preview and CSV | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| open .jsonl, five kinds of condition, preview and CSV | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| open .xlsx, five kinds of condition, preview and CSV | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| Excel and JSON downloads hold the right rows and take the typed name | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| records inside a JSON object, with dotted columns | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| a real Excel file, and choosing another sheet | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| an empty or broken file gives a message, and the page carries on | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| 1,000,000 rows of .csv, filtered and downloaded | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| 1,000,000 rows of .parquet, filtered and downloaded | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| drop a file on the page | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| set a condition and download with the keyboard only | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after opening one .csv online, opens .csv files with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after opening one .xlsx online, opens .xlsx files with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after opening one .json online, opens .json files with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after opening one .parquet online, opens .parquet files with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| quit the browser, lose the network, start again: CSV, JSON and Parquet still open | works 1/1 | works 1/1 | works 1/1 | works 1/1 | not testable |
| a file opened while the site is still being kept for offline: the engine is kept too | **known break** 1/1 | **known break** 1/1 | **known break** 1/1 | **known break** 2/2 | **mixed** (works 0/2) |
| with no network and no engine kept yet, the page says so | **known break** 1/1 | **known break** 1/1 | **known break** 1/1 | **known break** 2/2 | **known break** 2/2 |
| filter page: loads clean, installs the service worker, nothing from other sites | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| filter page: fits a phone (390 px), light and dark, with files open | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after a reload the controls agree with what the page shows | works 1/1 | **known break** 1/1 | works 1/1 | **known break** 2/2 | works 2/2 |
| go home, come back with the Back button, open another file | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |

### Match

| Check | Chromium (control) 159.0.8154.112 | Firefox 155.0 | WebKit 26.6 | Firefox, older 128.0 | WebKit, older 18.0 |
| --- | --- | --- | --- | --- | --- |
| add details from CSV to a CSV, with untidy keys | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| add details from Parquet to a CSV, with untidy keys | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| add details from Excel to a CSV, with untidy keys | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| with key cleaning off, only identical keys match | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| compare two lists, look at one group, download it | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| reconcile amounts and dates, and the Excel report | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| swap A and B | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| drop two files at once; the bigger one goes first | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| choose a goal and run with the keyboard only | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| 1,000,000 rows of Parquet against 700 rows of CSV, downloaded | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after one use online, matches CSV files with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| match page: loads clean, installs the service worker, nothing from other sites | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| match page: fits a phone (390 px), light and dark, with files open | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| reloading while a match runs leaves a working button | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |

### Combine

| Check | Chromium (control) 159.0.8154.112 | Firefox 155.0 | WebKit 26.6 | Firefox, older 128.0 | WebKit, older 18.0 |
| --- | --- | --- | --- | --- | --- |
| PDFs reordered by dragging, by buttons and by keyboard | works 1/1 | works 1/1 | works 1/1 | works 1/1 | **broken** (works 0/1) |
| PDF thumbnails and the strip of pages are really drawn | works 1/1 | works 1/1 | works 1/1 | **known break** 2/2 | **known break** 2/2 |
| JPEG (one turned by EXIF) and PNG with a PDF | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| a HEIC photo is turned into a page, or refused with advice | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| locked PDFs, a wrong password, then the right one | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| an unlocked PDF gets its thumbnail | works 1/1 | works 1/1 | works 1/1 | **known break** 2/2 | **known break** 2/2 |
| CSVs with different headers and separators | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| Excel workbooks keep every sheet | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| dropped files; the kind follows them; a stray one is refused | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| a broken file is flagged and the rest still combine | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after one visit, combines PDFs with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| after one visit, draws PDF previews with no network | works 1/1 | works 1/1 | works 1/1 | **known break** 2/2 | **known break** 2/2 |
| combine page: offers a new version, and Reload switches to it | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| combine page: loads clean, installs the service worker, nothing from other sites | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| combine page: fits a phone (390 px), light and dark, with files open | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| a reload keeps the kind that was chosen | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |

### Home page

| Check | Chromium (control) 159.0.8154.112 | Firefox 155.0 | WebKit 26.6 | Firefox, older 128.0 | WebKit, older 18.0 |
| --- | --- | --- | --- | --- | --- |
| every page opens with no network | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| home page: offers a new version, and Reload switches to it | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| home page: loads clean, installs the service worker, nothing from other sites | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| home page: fits a phone (390 px), light and dark, with files open | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| the demo opens, holds focus, and closes with Escape, Back and the button | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| closing the demo gives focus back to the thumbnail after a mouse click | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| the demo video plays, with the service worker in charge | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |

### Browser features

| Check | Chromium (control) 159.0.8154.112 | Firefox 155.0 | WebKit 26.6 | Firefox, older 128.0 | WebKit, older 18.0 |
| --- | --- | --- | --- | --- | --- |
| Browser features the tools need | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |
| How far a wasm memory can grow in one tab (at least 2 GB) | works 1/1 | works 1/1 | works 1/1 | works 1/1 | works 1/1 |

### What some checks measured

Times are from a shared machine and show only that the work finishes; don't compare browsers with them.

- **Filter: 1,000,000 rows of .csv, filtered and downloaded**
  - Chromium (control) 159.0.8154.112: read in 3.9 s
  - Firefox 155.0: read in 3.3 s
  - WebKit 26.6: read in 4.5 s
  - Firefox, older 128.0: read in 8.3 s
  - WebKit, older 18.0: read in 13.1 s
- **Filter: 1,000,000 rows of .parquet, filtered and downloaded**
  - Chromium (control) 159.0.8154.112: read in 2.6 s
  - Firefox 155.0: read in 4.0 s
  - WebKit 26.6: read in 3.8 s
  - Firefox, older 128.0: read in 4.0 s
  - WebKit, older 18.0: read in 9.3 s
- **Match: 1,000,000 rows of Parquet against 700 rows of CSV, downloaded**
  - Chromium (control) 159.0.8154.112: Matched in 1.4 s.
  - Firefox 155.0: Matched in 1.6 s.
  - WebKit 26.6: Matched in 2.4 s.
  - Firefox, older 128.0: Matched in 5.2 s.
  - WebKit, older 18.0: Matched in 8.5 s.
- **Combine: a HEIC photo is turned into a page, or refused with advice**
  - Chromium (control) 159.0.8154.112: no HEIC decoder in this build, so the page refuses it with advice
  - Firefox 155.0: no HEIC decoder in this build, so the page refuses it with advice
  - WebKit 26.6: no HEIC decoder in this build, so the page refuses it with advice
  - Firefox, older 128.0: no HEIC decoder in this build, so the page refuses it with advice
  - WebKit, older 18.0: no HEIC decoder in this build, so the page refuses it with advice
- **Browser features the tools need**
  - Chromium (control) 159.0.8154.112: wasm exceptions: yes; module worker: yes; FileReaderSync slices: yes; worker canvas asked for a JPEG gives (HEIC only): image/jpeg; CSS :has, color-mix, dvh: yes; CSS text-wrap balance/pretty (cosmetic): true/true; Map.getOrInsertComputed (pdf.js): yes; Uint8Array.toHex (pdf.js): yes
  - Firefox 155.0: wasm exceptions: yes; module worker: yes; FileReaderSync slices: yes; worker canvas asked for a JPEG gives (HEIC only): image/jpeg; CSS :has, color-mix, dvh: yes; CSS text-wrap balance/pretty (cosmetic): true/false; Map.getOrInsertComputed (pdf.js): yes; Uint8Array.toHex (pdf.js): yes
  - WebKit 26.6: wasm exceptions: yes; module worker: yes; FileReaderSync slices: yes; worker canvas asked for a JPEG gives (HEIC only): image/jpeg; CSS :has, color-mix, dvh: yes; CSS text-wrap balance/pretty (cosmetic): true/true; Map.getOrInsertComputed (pdf.js): yes; Uint8Array.toHex (pdf.js): yes
  - Firefox, older 128.0: wasm exceptions: yes; module worker: yes; FileReaderSync slices: yes; worker canvas asked for a JPEG gives (HEIC only): image/jpeg; CSS :has, color-mix, dvh: yes; CSS text-wrap balance/pretty (cosmetic): true/false; Map.getOrInsertComputed (pdf.js): no; Uint8Array.toHex (pdf.js): no
  - WebKit, older 18.0: wasm exceptions: yes; module worker: yes; FileReaderSync slices: yes; worker canvas asked for a JPEG gives (HEIC only): image/png; CSS :has, color-mix, dvh: yes; CSS text-wrap balance/pretty (cosmetic): true/false; Map.getOrInsertComputed (pdf.js): no; Uint8Array.toHex (pdf.js): no
- **How far a wasm memory can grow in one tab (at least 2 GB)**
  - Chromium (control) 159.0.8154.112: 3.95 GB
  - Firefox 155.0: 3.95 GB
  - WebKit 26.6: 3.95 GB
  - Firefox, older 128.0: 3.95 GB
  - WebKit, older 18.0: 3.95 GB

## App bugs

### 1. Combine shows no PDF previews in browsers older than Safari 26.2, Firefox 144 or Chrome 145

- **What happens:** No thumbnail is drawn: the row keeps its plain file icon. The strip of pages says "Previews aren't available for this file. It will still be merged." (WebKit 18.0, Firefox 128) or shows numbered blank tiles (WebKit 18.4, Firefox 137). Unlocking, reordering, combining and the downloaded PDF are all correct.
- **Exact error:**
  - `WebKit 18.0: ReferenceError: Can't find variable: Iterator`
  - `Firefox 128: ReferenceError: Iterator is not defined`
  - `WebKit 18.4: TypeError: this.#n.getOrInsertComputed is not a function`
  - `Firefox 137: TypeError: this[#n].getOrInsertComputed is not a function`
- **Cause:** src/pdf/preview.ts:29-30 loads the modern build of pdf.js 6, which uses the global `Iterator` and `Map.prototype.getOrInsertComputed` without a fallback. MDN lists the second from Safari 26.2, Firefox 144 and Chrome 145. The failure is swallowed at src/main.ts:287 ("Keep the icon"), so nothing is said on the page or in the console.
- **How sure:** Certain of the cause: the errors above were read from the page in four older builds, and the fix below was tried in three of them. That real Safari before 26.2 behaves the same follows from MDN's version table, not from a Mac.
- **Suggested fix (not made here):** Import `pdfjs-dist/legacy/build/pdf.mjs` and `pdfjs-dist/legacy/build/pdf.worker.min.mjs?url` in src/pdf/preview.ts, the build pdf.js ships for older browsers. It adds about 56 KB to each of the two files (before compression) and no new dependency. Tried in a scratch copy: thumbnails and page strips are drawn in WebKit 18.0 and 18.4 and Firefox 128.
- **Checks:** `combine/pdf-previews`, `combine/encrypted-previews`, `combine/offline-previews` in Firefox, older 128.0 and WebKit, older 18.0. Expected failures in lib/known.mjs; Chromium passes them.

### 2. Filter: after a reload in Firefox, "Show query" is ticked but the query is hidden

- **What happens:** Tick "Show query", reload the page, open a file: the box is still ticked but no query is shown. Unticking and ticking it again puts it right.
- **Exact error:**
  - `No error is raised: #show-sql is checked while #sql-box is hidden.`
- **Cause:** Firefox puts form controls back as they were after a reload. src/filter/main.ts:251 shows or hides the query only when the box changes, and filter.html:80 starts it hidden, so the restored tick has no effect.
- **How sure:** Certain. Firefox 155 and 128 also keep a tick on a bare page with one checkbox; Chromium and WebKit do not.
- **Suggested fix (not made here):** Set the box once at start-up as well: `sqlBox.hidden = !showSql.checked;`. Tried in a scratch copy: the box then agrees with the tick in Firefox.
- **Checks:** `filter/reload-controls` in Firefox 155.0 and Firefox, older 128.0. Expected failures in lib/known.mjs; Chromium passes them.

### 3. Filter and Match: offline, with the query engine not kept yet, the page stays at "Opening…" for ever

- **What happens:** Visit the page once, never open a file, lose the network, open a file. The page should say "Filter rows needs to be online once to load its query engine", but it stays at "Opening orders.csv… The first time, blobsmash loads its query engine". Every later file waits too, until the page is reloaded.
- **Exact error:**
  - `Chromium: uncaught in the worker: TypeError: Failed to fetch`
  - `Firefox: TypeError: NetworkError when attempting to fetch resource.`
  - `WebKit: Unhandled Promise Rejection: TypeError: Load failed`
- **Cause:** src/filter/engine.ts:54 awaits `db.instantiate(wasm)`. DuckDB's worker fetches the engine without passing a failed fetch back, so the promise never settles and the message written for this case at src/filter/engine.ts:71 is never reached.
- **How sure:** Certain; the same in every browser, Chromium included, so this is not a Firefox or Safari problem. Match shares the code (src/filter/engine.ts); its page was not tried.
- **Suggested fix (not made here):** Fetch the engine in `boot()` before `db.instantiate`, and throw if that fails; the service worker answers the second request from its copy. Tried in a scratch copy: the message appears in Chromium, Firefox and WebKit.
- **Checks:** `filter/engine-out-of-reach` in Chromium (control) 159.0.8154.112 and Firefox 155.0 and WebKit 26.6 and Firefox, older 128.0 and WebKit, older 18.0. Expected failures in lib/known.mjs.

### 4. Filter and Match: a file opened in the first moments of a first visit leaves the tool unusable offline

- **What happens:** On a first visit, open a file before the service worker has finished fetching its 234 files (likely on a slow line). The file opens. Afterwards the page says it works offline, but the engine was never kept: without a network the next file never opens (bug 3). Opening one more file online puts it right.
- **Exact error:**
  - `After the service worker takes charge its cache holds no duckdb-eh-*.wasm (0 files; 1 when the file is opened later).`
- **Cause:** The engine is left out of the install list on purpose and kept by src/sw.ts:58 when a page first asks for it. A page that isn't controlled yet asks the network directly, so src/sw.ts never sees that request.
- **How sure:** Certain; the same in every browser, Chromium included. The check holds back one of the 234 files for ten seconds to make the timing repeatable. How often people meet it is not known.
- **Suggested fix (not made here):** After `db.instantiate`, if `navigator.serviceWorker.controller` is empty, wait for `controllerchange` and fetch the engine once more so the service worker keeps it (the Parquet and JSON add-ons need the same). Tried in a scratch copy: the engine is kept and the file opens offline in Chromium, Firefox and WebKit.
- **Checks:** `filter/first-use-slow-network` in Chromium (control) 159.0.8154.112 and Firefox 155.0 and WebKit 26.6 and Firefox, older 128.0 and WebKit, older 18.0. Expected failures in lib/known.mjs.

## Failed at times, cause not found

- **Combine: PDFs reordered by dragging, by buttons and by keyboard**, WebKit, older 18.0: failed 1 of 1 runs. Dragging the last PDF to the top left the order as it was. Everything else on the page went on working. Cause not found. The rows may have moved between measuring the handle and pressing it, which would be a mistake in the check; that was not shown.
- **Filter: a file opened while the site is still being kept for offline: the engine is kept too**, WebKit, older 18.0: failed 1 of 2 runs. The first CSV never opened, online, and DuckDB's engine logged `RuntimeError: Out of bounds memory access`. Cause not found. It is a crash inside the engine. This column uses a stand-in for a file API this Linux build lacks, so it may not say anything about Safari 18.

## Limits of Playwright's builds

These are gaps in the test builds, not in blobsmash.

- **WebKit 18.0 and 18.4 for Linux lack `FileSystemSyncAccessHandle`.** DuckDB's worker names it, so
  opening a CSV or JSON file in Filter failed there with "Can't find variable: FileSystemSyncAccessHandle".
  MDN says Safari has had it since 15.2, and the current WebKit build has it. For the older WebKit column the
  test server puts an empty stand-in at the top of DuckDB's worker, so the rest could be
  tested. If anyone does report that message from a real Safari, this is where to start.
- **WebKit 18.0 and 18.4 for Linux lose the Cache API when the profile is on disk.** A bare page that writes one entry reads back
  nothing, in the same session and after a restart, while IndexedDB and localStorage last. So "quit the browser, start again offline"
  can't be tested there. It works in WebKit 26.6, and going offline without quitting works in both. Worth doing by hand (6 below).
- **HEIC.** None of these builds can decode it, so only the "this browser can't open HEIC photos" path
  was tested. Turning a HEIC photo into a page is untested.
- **Phone size is only a window 390 pixels wide.** No touch, no on-screen keyboard, no toolbars that come and go.
- **Drops are made in the page** with real files in a `DataTransfer`, not dragged from a desktop.
- **Selects, checkboxes and the file picker** are drawn by Linux here and look different on a Mac.
- **Memory.** WebAssembly could reserve about 4 GB in each build. An iPhone gives a tab far less, and no Linux build can show how much.
- **The control isn't quite Playwright's own.** This machine has its own Chromium build; the version in the table is the one that ran.

## Mistakes in the checks, found and fixed

Listed so nobody finds them again and takes them for bugs.

- In Chromium, a download named with accents was called "download". The machine had no UTF-8 locale; `run.mjs` now sets one.
- Holding back all 169 character maps to imitate a slow line used up Firefox's and WebKit's connections, so
  nothing else loaded. The check holds back one file.
- `setOffline` in WebKit also cuts off what the service worker would answer, which hid the "Opening…" hang. The checks
  stop the server instead.
- Older Playwright's own `reload()` makes Firefox forget the form, which hid bug 2 in Firefox 128. The check uses the page's reload.
- Older Playwright's `waitForFunction` needs `eval`, which the site's CSP blocks, as it should. The checks poll another way.
- Runs side by side rewrote each other's test files. A browser may refuse a chosen file that was replaced since: a probe got the
  same `NotFoundError` in WebKit 26.6 (1 try in 3) and `NotReadableError` in Chromium (3 in 3). Two WebKit checks failed that way
  until the files were made only once.
- Shares of dark pixels expected in thumbnails, and "5.0" where the workbook rightly holds the number 5.

## How the fixes were tried

`src/` is unchanged in this branch. A scratch copy of the site with all four suggested fixes was built, and the checks for the
known breaks were run against it with `CHECKS_DIST`. Each turned red with 'Known break "…" no longer happens': bugs 2, 3 and 4 in
Firefox 155.0, bug 1 in WebKit 18.0. Bugs 1, 3 and 4 were also tried in other browsers, as each entry says.

## Ten million rows, once

Not part of the suite, because it needs the whole machine. Filter opened 10,000,000 rows of Parquet (88 MB) and of CSV
(374 MB), two conditions gave the right 10,308 rows, and the CSV download had them all, in Chromium, Firefox and WebKit. One run each.

| | Parquet opened in | CSV opened in |
|---|---|---|
| Chromium | 1.8 s | 5.0 s |
| Firefox 155.0 | 1.7 s | 7.6 s |
| WebKit 26.6 | 3.0 s | 6.4 s |

## Worth knowing

- Firefox warns in its console that DuckDB's engine uses the old form of WebAssembly exceptions, which is "deprecated and
  should no longer be used". It works today; a later DuckDB build will be needed one day.
- The PDF check's dates come from MDN's compatibility data, version 8.1.14 (December 2026).

## To try by hand on a Mac and an iPhone

About twenty minutes. The first four matter most.

1. **iPhone, Combine: a HEIC photo.** Add a photo straight from the library with a PDF. The page should appear, the right way up.
2. **iPhone, Filter: the download.** Download a CSV, wait 15 seconds before tapping Download in Safari's question, then open it from
   Files. The site lets go of the file after 10 seconds (src/filter/main.ts:329, src/match/main.ts:565), so a slow tap may fail. This is a suspicion, not a finding.
3. **iPhone, Filter: a big file.** Try 100 MB, then 300 MB. See if the page reloads itself, which is how Safari says it ran out of memory.
4. **iPhone, file picker.** Can you pick .parquet, .jsonl and .tsv files, or are they greyed out?
5. **Safari on an older system** (iOS 18, or macOS 15 without updates): thumbnails in Combine should be missing (bug 1), and everything else should work.
6. **iPhone, offline.** Open Filter, open a file, turn on flight mode, close Safari, come back. Also from the Home Screen.
7. **iPhone, Combine: reorder** by dragging the grip with a finger, with enough files to scroll.
8. **iPhone, typing.** Tap a value box in Filter: does the page zoom in or the keyboard cover the count?
9. **Mac Safari: drag files** from Finder onto each page, and two at once onto Match.
10. **Mac Safari: Tab key.** Safari skips links and buttons unless Settings > Advanced > "Press Tab to highlight each item" is on. Check the order feels right with it on.
11. **Mac Safari: the demo video** plays with sound and captions, and seeking works.
12. **Mac Safari: a private window.** Open a Parquet file in Filter.
