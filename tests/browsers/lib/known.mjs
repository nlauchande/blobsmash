/**
 * Breaks found and traced: expected failures, one entry each. The check goes red when the break
 * stops happening (take the entry out) or when it fails with some other error.
 *
 * `columns` are names from lib/columns.mjs. `error` must match the check's failure. `trouble`
 * matches page errors that this break causes in other checks, which would otherwise fail too.
 */
export const KNOWN = [
  {
    id: 'pdf-previews-need-newest-browsers',
    title: 'Combine shows no PDF previews in browsers older than Safari 26.2, Firefox 144 or Chrome 145',
    checks: ['combine/pdf-previews', 'combine/encrypted-previews', 'combine/offline-previews'],
    columns: ['firefox-128', 'webkit-18'],
    error: /\.file__thumb canvas/,
    trouble: /Can't find variable: Iterator|Iterator is not defined|getOrInsertComputed|GlobalWorkerOptions/,
    seen: 'No thumbnail is drawn: the row keeps its plain file icon. The strip of pages says "Previews aren\'t available for this file. It will still be merged." (WebKit 18.0, Firefox 128) or shows numbered blank tiles (WebKit 18.4, Firefox 137). Unlocking, reordering, combining and the downloaded PDF are all correct.',
    exact: [
      "WebKit 18.0: ReferenceError: Can't find variable: Iterator",
      'Firefox 128: ReferenceError: Iterator is not defined',
      "WebKit 18.4: TypeError: this.#n.getOrInsertComputed is not a function",
      'Firefox 137: TypeError: this[#n].getOrInsertComputed is not a function',
    ],
    cause: 'src/pdf/preview.ts:29-30 loads the modern build of pdf.js 6, which uses the global `Iterator` and `Map.prototype.getOrInsertComputed` without a fallback. MDN lists the second from Safari 26.2, Firefox 144 and Chrome 145. The failure is swallowed at src/main.ts:287 ("Keep the icon"), so nothing is said on the page or in the console.',
    causeAt: ['src/pdf/preview.ts:29', 'src/main.ts:287'],
    sure: 'Certain of the cause: the errors above were read from the page in four older builds, and the fix below was tried in three of them. That real Safari before 26.2 behaves the same follows from MDN\'s version table, not from a Mac.',
    fix: "Import `pdfjs-dist/legacy/build/pdf.mjs` and `pdfjs-dist/legacy/build/pdf.worker.min.mjs?url` in src/pdf/preview.ts, the build pdf.js ships for older browsers. It adds about 56 KB to each of the two files (before compression) and no new dependency. Tried in a scratch copy: thumbnails and page strips are drawn in WebKit 18.0 and 18.4 and Firefox 128.",
  },
  {
    id: 'show-query-box-after-reload',
    title: 'Filter: after a reload in Firefox, "Show query" is ticked but the query is hidden',
    checks: ['filter/reload-controls'],
    columns: ['firefox', 'firefox-128'],
    error: /"Show query" is ticked but the box isn't/,
    seen: 'Tick "Show query", reload the page, open a file: the box is still ticked but no query is shown. Unticking and ticking it again puts it right.',
    exact: ['No error is raised: #show-sql is checked while #sql-box is hidden.'],
    cause: 'Firefox puts form controls back as they were after a reload. src/filter/main.ts:251 shows or hides the query only when the box changes, and filter.html:80 starts it hidden, so the restored tick has no effect.',
    causeAt: ['src/filter/main.ts:251', 'filter.html:80'],
    sure: 'Certain. Firefox 155 and 128 also keep a tick on a bare page with one checkbox; Chromium and WebKit do not.',
    fix: 'Set the box once at start-up as well: `sqlBox.hidden = !showSql.checked;`. Tried in a scratch copy: the box then agrees with the tick in Firefox.',
  },
  {
    id: 'offline-without-engine-hangs',
    title: 'Filter and Match: offline, with the query engine not kept yet, the page stays at "Opening…" for ever',
    checks: ['filter/engine-out-of-reach'],
    columns: ['chromium', 'firefox', 'webkit', 'firefox-128', 'webkit-18'],
    error: /needs to be online once[\s\S]*Opening orders\.csv…/,
    seen: 'Visit the page once, never open a file, lose the network, open a file. The page should say "Filter rows needs to be online once to load its query engine", but it stays at "Opening orders.csv… The first time, blobsmash loads its query engine". Every later file waits too, until the page is reloaded.',
    exact: [
      'Chromium: uncaught in the worker: TypeError: Failed to fetch',
      'Firefox: TypeError: NetworkError when attempting to fetch resource.',
      'WebKit: Unhandled Promise Rejection: TypeError: Load failed',
    ],
    cause: "src/filter/engine.ts:54 awaits `db.instantiate(wasm)`. DuckDB's worker fetches the engine without passing a failed fetch back, so the promise never settles and the message written for this case at src/filter/engine.ts:71 is never reached.",
    causeAt: ['src/filter/engine.ts:54', 'src/filter/engine.ts:71'],
    sure: 'Certain; the same in every browser, Chromium included, so this is not a Firefox or Safari problem. Match shares the code (src/filter/engine.ts); its page was not tried.',
    fix: 'Fetch the engine in `boot()` before `db.instantiate`, and throw if that fails; the service worker answers the second request from its copy. Tried in a scratch copy: the message appears in Chromium, Firefox and WebKit.',
  },
  {
    id: 'engine-not-kept-on-early-first-use',
    title: 'Filter and Match: a file opened in the first moments of a first visit leaves the tool unusable offline',
    checks: ['filter/first-use-slow-network'],
    columns: ['chromium', 'firefox', 'webkit', 'firefox-128', 'webkit-18'],
    error: /the engine is in the offline copy/,
    seen: 'On a first visit, open a file before the service worker has finished fetching its 234 files (likely on a slow line). The file opens. Afterwards the page says it works offline, but the engine was never kept: without a network the next file never opens (bug 3). Opening one more file online puts it right.',
    exact: ['After the service worker takes charge its cache holds no duckdb-eh-*.wasm (0 files; 1 when the file is opened later).'],
    cause: "The engine is left out of the install list on purpose and kept by src/sw.ts:58 when a page first asks for it. A page that isn't controlled yet asks the network directly, so src/sw.ts never sees that request.",
    causeAt: ['src/sw.ts:58'],
    sure: 'Certain; the same in every browser, Chromium included. The check holds back one of the 234 files for ten seconds to make the timing repeatable. How often people meet it is not known.',
    fix: 'After `db.instantiate`, if `navigator.serviceWorker.controller` is empty, wait for `controllerchange` and fetch the engine once more so the service worker keeps it (the Parquet and JSON add-ons need the same). Tried in a scratch copy: the engine is kept and the file opens offline in Chromium, Firefox and WebKit.',
  },
];

/** Failures that came and went, with no cause found. Listed, not explained; the cells stay "mixed". */
export const UNSETTLED = [
  {
    check: 'combine/pdf-order',
    column: 'webkit-18',
    seen: 'Dragging the last PDF to the top left the order as it was. Everything else on the page went on working.',
    thought: 'Cause not found. The rows may have moved between measuring the handle and pressing it, which would be a mistake in the check; that was not shown.',
  },
  {
    check: 'filter/first-use-slow-network',
    column: 'webkit-18',
    seen: "The first CSV never opened, online, and DuckDB's engine logged `RuntimeError: Out of bounds memory access`.",
    thought: 'Cause not found. It is a crash inside the engine. This column uses a stand-in for a file API this Linux build lacks, so it may not say anything about Safari 18.',
  },
];

/** What a check's outcome means, given the known break expected of it (if any). */
export function verdict(expected, message) {
  if (message === undefined) return expected ? 'fixed' : 'works';
  return expected?.error.test(message) ? 'known break' : 'broken';
}
