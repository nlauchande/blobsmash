# Intent: 0005-filter-rows

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-14

## Problem
People get data files that are too big or awkward to open: a CSV Excel can't load, a Parquet
export, a JSON dump. Today they need a database, Python, or an upload to someone's server just
to pull out "the rows for Cape Town over 5,000". blobsmash only combines files; it can't look
inside one.

Natu wants the second blobsmash tool, **Filter rows**, built on the same promise as the first:
the code comes from blobsmash.com, and all the work happens in the visitor's browser. Files are
never sent anywhere, and after the first visit the tool works with no internet. A prototype
(branch `prototype/filter-rows`) showed this works for 2M-row files; Natu asked on 2026-12-14 to
productionize it.

## Outcome
- blobsmash has two tools, shown as two cards under the intro on both pages: **Combine files**
  (the home page, as today) and **Filter rows** (`filter.html`). The current tool's card is
  marked; the other links to it.
- On Filter rows, someone opens one CSV, Excel, Parquet or JSON file (picker or drop) and sees
  its name, size, row count and columns with their types (Text, Number, Date, Yes/No).
- They build a filter from pickers (column, condition, value), matching all or any, with no SQL.
  "Show query" reveals the SQL.
- A live count ("41,446 of 2M rows match") and the first 100 matching rows update as they pick.
- They download the matching rows as CSV, Excel or JSON.
- Workbooks with several sheets get a sheet picker. Nested JSON objects become their own
  columns (`address.city`).
- Nothing about the file leaves the browser. The page's CSP stays `connect-src 'self'`.
- After first use the tool works offline, including the query engine.
- A 2M-row, 125 MB CSV opens in under 10 s and a filter updates in under 1 s on a recent laptop.

## Out of scope
- Plain-words filters with a local model (the prototype's placeholder box is left out until that
  change, so we don't show a feature that doesn't work).
- Saved recipes, sorting, picking columns to keep, grouping or charts.
- Match two files (its own change, reusing this engine).
- More than one file at a time on Filter rows.

## Constraints
- New runtime dependency `@duckdb/duckdb-wasm` (about 8 MB compressed), loaded only when a file
  is opened on Filter rows. Visitors who only combine files never download it.
- No third-party requests at runtime: DuckDB's Parquet and JSON add-ons are served from this site.
- The approved acceptance tests of changes 0000 to 0004 stay as they are and keep passing.
