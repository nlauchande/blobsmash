# Intent: 0007-match-two-files

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-14

## Problem
People often have two files that describe the same things: orders and a customer list, a CRM
export and a billing list, a bank statement and a ledger. Today they line them up with
VLOOKUP, which is slow, breaks on files Excel can't open, and trips on details such as "00123"
vs 123 or trailing spaces. Otherwise they need SQL, Python or an upload to someone's server.

Natu wants **Match two files** as the third blobsmash task, on the same promise: everything
runs in the visitor's browser, nothing is uploaded, and it works offline after the first visit.
Wireframes (project files `match-two-files/wireframes/`, reconcile in `reconcile/`) were
discussed on 2026-12-14. Natu named two jobs beyond a lookup: matching customers across two
lists, and reconciling two files.

## Outcome
- The home task list gets a row **Match two files** → `match.html`.
- On `match.html`, someone adds two files (CSV, Excel, Parquet or JSON, which can be different
  types) and picks one of three goals:
  1. **Add details**: every row of file A, plus chosen columns from file B where the key
     matches (a VLOOKUP).
  2. **Compare two lists**: who is in both, only in A, only in B.
  3. **Reconcile**: rows that pair up on a key, then checks that chosen columns agree, within
     a tolerance (amount within R 0.01, date within 3 days). Result groups: agree, differ, only
     in A, only in B, and the gap between the two files' totals, explained by those groups.
- blobsmash suggests which columns to match on and shows how many rows pair up before running.
- Keys are cleaned by default: case, extra spaces and leading zeros on number-like keys are
  ignored. One or more key columns.
- Duplicate keys are found and explained, not silently multiplied.
- The result is previewed (first 100 rows, counts per group) and downloads as CSV or Excel;
  a reconciliation downloads as one Excel report with a sheet per group and a summary.
- Nothing leaves the browser. The CSP stays `connect-src 'self'`. After the first use it works
  offline, engine included.
- Two files of 1M and 100k rows match in under 5 s on a recent laptop.

## Out of scope
- Near matches on names ("T. Mokoena" vs "Thandi Mokoena"). A later change.
- Many-to-one reconciliation (one payment covering two invoices). A later change.
- Handing the result straight to Filter rows ("Filter these results"); for now people download
  and open the result there.
- Saved recipes, more than two files, editing cells.

## Constraints
- No new dependencies: it reuses `@duckdb/duckdb-wasm`, the Excel reader and writer, and the
  Filter rows engine. DuckDB loads only on `match.html` and `filter.html`.
- The approved acceptance tests of earlier changes stay as they are and keep passing, apart from
  the home page row count in 0006 (see the spec).
