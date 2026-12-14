# Plan: 0005-filter-rows

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Bring the engine, page and styles over from `prototype/filter-rows`, without its
   plain-words box, recipe button and build-time download of the add-ons.
2. Commit the Parquet and JSON add-ons under `public/duckdb-ext/v1.5.4/wasm_eh/`, with their
   hashes in `src/filter/extensions.ts` (D1).
3. Pure helpers in `src/filter/query.ts`: struct flattening (D2) and `copySql` (D3);
   `src/filter/excel.ts` for sheets (D4), used by the Excel worker.
4. Engine: sheet choice, JSON unwrap and flatten, CSV/JSON export, friendly errors (empty file,
   offline before first use), no spill to disk.
5. Page: tool cards on both pages (D5), sheet picker, Download JSON.
6. Service worker: serve cached pages as themselves, keep `.wasm` on first fetch; precache skips
   DuckDB `.wasm`.
7. Unit and acceptance tests, then the Playwright run in the PR.

## Files touched
- `filter.html`, `index.html` (tool cards), `vite.config.ts` (second input)
- `src/filter/`: `main.ts`, `engine.ts`, `query.ts`, `excel.ts`, `excel-worker.ts`,
  `excel-export-worker.ts`, `extensions.ts`, `filter.css`
- `src/style.css` (tool cards), `src/sw.ts`, `tools/pwa.ts`
- `public/duckdb-ext/v1.5.4/wasm_eh/{parquet,json}.duckdb_extension.wasm`
- `package.json`, `package-lock.json` (`@duckdb/duckdb-wasm` 1.33.1-dev57.0, exact)
- `tests/filter-query.test.ts`, `tests/acceptance/0005-filter-rows/`

## Risks
- DuckDB-WASM's npm `latest` is a dev build. If it breaks, pin back; the add-on hashes test
  fails when the version and files drift apart.
- Big files can exceed the browser's WebAssembly memory. DuckDB reports out-of-memory, the page
  shows it, and nothing hangs. Spilling to disk is off (`temp_directory = ''`): DuckDB-WASM can't
  truncate its virtual files, which failed COPY after loading a 141 MB JSON file.
- Only Chrome is tested here (headless). Safari and Firefox are untested.
