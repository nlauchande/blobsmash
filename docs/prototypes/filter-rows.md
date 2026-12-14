# Filter rows: prototype notes

Branch `prototype/filter-rows`. A throwaway prototype to discuss before writing
`changes/NNNN-filter-rows` (intent and spec). Not for merging as is.

## What it does

- `filter.html`: open one CSV, Excel (.xlsx), Parquet or JSON (.json, .jsonl, .ndjson) file.
  A JSON file that is one object wrapping an array of records (`{"data": [...]}`) is unwrapped.
  Nested objects show as one Text column for now. Shows columns with types.
- Pickers (column, condition, value) with match all/any; "Show query" reveals the SQL.
- Live count ("41,446 of 2M rows match"), first 100 rows, Download CSV / Excel.
- Plain-words box and "Save as recipe" are placeholders.

## How

- DuckDB-WASM (eh bundle), loaded only when a file is opened, in its own worker.
- CSV and Parquet are read from disk via the File API (no full copy in memory for the read).
  CSV is loaded into a DuckDB table so each filter change is fast; Parquet is queried in place.
- Excel is converted to CSV in a worker by our own reader (`src/table/xlsx.ts`), not DuckDB's
  excel extension.
- Parquet and JSON need DuckDB extensions (3.2 MB and 0.8 MB). `tools/duckdb-ext.ts` fetches them at build time,
  checks a pinned sha256 and serves it from this site. CSP is unchanged (`connect-src 'self'`).
- Values become escaped SQL literals (`src/filter/query.ts`, unit tested).

## Measured (headless Chrome, this cloud box)

| File | Open | Count with 3 conditions | CSV download |
|---|---|---|---|
| 2M-row CSV, 125 MB | 4.4 s | 203 ms | 280 ms |
| 2M-row Parquet, 31 MB | 2.7 s | 611 ms | 760 ms |
| 1M-row JSON Lines, 141 MB | 3.8 s | 31 ms | 127 ms |

No requests left localhost in any run. Counts match DuckDB on the command line.

## Open questions for the spec

- **Size:** new runtime dependency `@duckdb/duckdb-wasm` (~36 MB wasm, ~8 MB gzipped) plus the
  3.2 MB parquet and 0.8 MB json extensions. Not precached at install; the service worker keeps them on first use.
- **Build-time network:** the parquet extension is downloaded during the build. Commit it instead?
- `@duckdb/duckdb-wasm` npm "latest" is a dev tag (1.33.1-dev57.0, DuckDB v1.5.4); pinned exactly.
- Very large CSVs (several GB) may hit the browser's wasm memory limit when loaded into a table;
  fallback could query the CSV in place (slower per change).
- Excel: first non-empty sheet only; sheet picker?
- Excel download capped at 1,048,575 rows (button disabled past that).
- Separate page vs. a tile on the home page's picker.
- JSON: flatten nested objects into separate columns (address.city)? Offer Download JSON?
