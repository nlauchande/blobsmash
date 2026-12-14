# Spec: 0005-filter-rows

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0005-filter-rows`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

Routine: the CSP does not change, no data leaves the browser, and no auth, payments or gate
tooling are touched. It does add a runtime dependency and change the service worker, so both are
called out below and in the PR.

## Decisions (recommended, for Natu to confirm when approving)
| # | Question | Recommendation | Why |
|---|---|---|---|
| D1 | DuckDB's Parquet and JSON add-ons: fetch at build, or commit them? | **Commit** them to `public/duckdb-ext/` (4 MB), with pinned SHA-256 hashes checked by a test | Builds work offline and never depend on duckdb.org being up; the hash test catches a wrong file |
| D2 | Nested JSON objects | **Flatten objects into columns** (`address.city`), up to 3 levels; lists stay one Text column | Pickers then work on the inner fields people actually filter on |
| D3 | Download JSON | **Yes**, as JSON Lines (`.jsonl`, one record per line) | Cheap with DuckDB; JSON Lines streams and opens in every data tool |
| D4 | Excel sheet picker | **Yes**, shown only when a workbook has more than one sheet with data | The prototype silently read only the first sheet |
| D5 | Where the tool lives | **Its own page** `filter.html`, with tool cards on both pages (the mockup) | Each tool keeps its own headline; "Match two files" becomes a third card |

## Behaviour

### Pages and navigation
1. `filter.html` is a second page, built by Vite (`build.rollupOptions.input`) and served next to
   `index.html`.
2. Both pages show `<nav class="tools" aria-label="Tools">` under the intro with two links:
   **Combine files** (`./`) and **Filter rows** (`./filter.html`). The link to the current page
   has `aria-current="page"`. On narrow screens each card shows only its title.
3. On the home page the cards sit above "What do you want to combine?". Nothing else on the home
   page changes.

### Opening a file
4. Filter rows accepts one file: `.csv`, `.tsv`, `.txt`, `.xlsx`, `.xlsm`, `.parquet`, `.pq`,
   `.json`, `.jsonl`, `.ndjson`. Anything else gets "“name” isn’t a CSV, Excel, Parquet or JSON
   file." and nothing changes.
5. DuckDB-WASM (the `eh` build) is loaded the first time a file is opened, never on page load,
   and never on the home page. It runs in its own Web Worker. Extension auto-install and
   auto-load are off; the custom extension repository is this site's `./duckdb-ext`.
6. CSV and JSON are read from disk through the File API, loaded into an in-memory DuckDB table,
   and the file handle is then released. Parquet is queried in place.
7. Excel is read by blobsmash's own `.xlsx` reader (`src/table/xlsx.ts`) in a worker and turned
   into CSV for DuckDB. Dates become `YYYY-MM-DD` (or `YYYY-MM-DD HH:MM:SS`). When the workbook has
   more than one sheet with data, a **Sheet** picker lists them (D4); changing it reloads the data
   and clears the filter.
8. JSON: a top-level array, JSON Lines, or one object holding an array of objects
   (`{"data": [...]}`, the first such array is used, and the file line says
   "Rows from “data”"). Nested objects are flattened into columns named with dots, up to 3 levels
   (D2). Lists stay one column, shown as Text.
9. The file card shows name, size, row count, column count and how long reading took, then one
   chip per column with its type: Text, Number, Date or Yes/No (from DuckDB's type).

### Building the filter
10. Each condition row is column → condition → value, with a remove button. "+ Add condition"
    adds a row. "Keep rows that match **all/any** of these" joins them with AND/OR.
11. Conditions depend on the column's type:
    - Text: is, is not, contains, does not contain, starts with, ends with, is one of (comma
      list), is empty, is not empty. Text matching ignores case.
    - Number: =, ≠, >, ≥, <, ≤, between, is empty, is not empty.
    - Date: is on, is before, is after, is between (values as `YYYY-MM-DD`), is empty, is not empty.
    - Yes/No: is yes, is no, is empty.
12. Text value boxes suggest the column's 30 most common values.
13. A row with a missing or invalid value is left out of the query (so the count stays live while
    typing), and under it a hint says "Type a number" or "Use a date like 2026-01-31".
14. Values are always written as escaped SQL literals and column names as quoted identifiers;
    nothing typed is pasted into SQL raw.
15. "Show query" (off by default) shows the full `SELECT` against the file name, with a Copy button.

### Result
16. The count reads "**N** of T rows match" with the time taken, and updates 250 ms after the last
    change. A slower earlier answer never replaces a newer one.
17. A table shows the first 100 matching rows; below it, when there are more, "Showing the first
    100. The download has all N."
18. Downloads, named from the "Save as" box (default `<file>-filtered`):
    - **Download CSV**: every matching row, with a header.
    - **Download Excel**: disabled over 1,048,575 matching rows, with a title saying why.
    - **Download JSON**: every matching row as JSON Lines (D3).
    All are disabled when nothing matches.

### Privacy, offline, size
19. The CSP in `vite.config.ts` is unchanged.
20. The Parquet and JSON add-ons for the pinned DuckDB version are committed under
    `public/duckdb-ext/<version>/wasm_eh/` (D1), and their SHA-256 hashes are listed in
    `src/filter/extensions.ts`.
21. The service worker precaches `filter.html` and the small files as usual, but not the DuckDB
    `.wasm` files (36 MB engine, add-ons). It keeps a copy of any `.wasm` the first time it is
    fetched, so the tool works offline after first use. This is an exception to the "precache every
    runtime file" rule, like the demo video in 0003, so installing the app doesn't download 40 MB
    nobody asked for.
22. A navigation to a page the service worker has (such as `filter.html`) is served as that page;
    any other navigation still falls back to the home page.
23. `@duckdb/duckdb-wasm` is pinned to an exact version (npm's `latest` is currently a dev build,
    `1.33.1-dev57.0`, DuckDB v1.5.4).

## Edge cases
- Empty file or a workbook with no data: "That file has no rows." and the drop area stays.
- A file DuckDB can't parse: "Couldn’t read <name>: <DuckDB's message>".
- Opening another file replaces the first and resets the filter.
- A file bigger than the browser's WebAssembly memory (around 4 GB in Chrome) fails with
  DuckDB's out-of-memory message; it doesn't hang the page.
- Columns with odd names (quotes, spaces, dots) work, because names are always quoted.
- Offline before first use: opening a file says the query engine needs one online visit first.

## Acceptance tests
Each row maps to a test in `tests/acceptance/0005-filter-rows/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Picker rows become a WHERE clause: escaping, case-insensitive text, typed numbers and dates, `between`, `is one of`, all/any, incomplete rows skipped | `query.test.ts` › where clause |
| 2 | DuckDB types map to Text/Number/Date/Yes/No, and each family offers the conditions in item 11 | `query.test.ts` › families and conditions |
| 3 | Invalid numbers and dates give the item 13 hints | `query.test.ts` › hints |
| 4 | Nested JSON columns flatten to dotted names up to 3 levels; lists are left alone | `query.test.ts` › flatten |
| 5 | The export statements write CSV with a header, and JSON Lines | `query.test.ts` › exports |
| 6 | An `.xlsx` with two sheets lists both, and converting the second gives its rows as CSV with ISO dates | `excel.test.ts` › sheets |
| 7 | `filter.html` exists, is a Vite input, accepts the item 4 types, and loads `src/filter/main.ts` | `pages.test.ts` › filter page |
| 8 | Both pages have the tools nav with both links, and the current one is `aria-current="page"` | `pages.test.ts` › tool cards |
| 9 | The home page bundle never imports DuckDB; Filter rows imports it only dynamically | `pages.test.ts` › lazy engine |
| 10 | The CSP still has `connect-src 'self'` and no third-party host | `pages.test.ts` › CSP |
| 11 | The committed add-ons exist and match their pinned SHA-256 | `offline.test.ts` › add-ons |
| 12 | The precache list has `filter.html` and skips DuckDB `.wasm`; the service worker caches `.wasm` on first fetch and serves cached pages as themselves | `offline.test.ts` › service worker |
| 13 | `@duckdb/duckdb-wasm` is pinned to an exact version | `offline.test.ts` › pinned |

Behaviour with a real engine (2M-row CSV, Parquet, JSON Lines, wrapped JSON, Excel; counts
compared with DuckDB on the command line; downloads; no request leaving the site; offline after
first use; mobile layout) is checked in a real browser with Playwright. The commands and output
go in the PR.

## Open questions
- Should "Combine files" also get its own `combine.html` later, with a landing page listing the
  tools? Not in this change.
- Safari and Firefox: the prototype was only tested in Chrome. The PR will test Firefox too if
  available in the build environment.
