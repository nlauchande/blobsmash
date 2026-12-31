# Intent: 0009-match-10m

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-15

## Problem
Match two files runs out of the browser's memory (DuckDB-WASM stops at about 3.1 GB) when both
files are large. With Natu's two 10M-row customer files, "Compare two lists" fails: the match
builds one table holding every column of every row of both files (17M wide rows). Natu wants
Match to work at this size, since big files are where blobsmash stands out (no SQL, local,
free).

## Outcome
- On Natu's two 10M-row Parquet files in Chrome, all three goals finish and show their result
  tiles, totals (reconcile) and a preview, without an out-of-memory error.
- CSV downloads of results this size work. Excel keeps its 1,048,575-row sheet limit and says so.
- Results on small files are exactly the same as today (same rows, columns, order and groups).

## Out of scope
- Files larger than the browser can open at all; other browsers than Chrome (still untested).
- Fuzzy matching, many-to-one reconciliation.

## Constraints
- Files never leave the browser; CSP, dependencies and offline behaviour unchanged.
- The approved 0007 and 0008 acceptance tests keep passing unchanged.
