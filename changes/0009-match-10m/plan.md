# Plan: 0009-match-10m

Built ahead of approval at the owner's request; the intent and spec are still drafts.

1. `src/match/pairs.ts` (new, pure SQL): the pairs table for each goal, reading a slice of whole
   rows back, sums through the pairs, cutting a group into slices. Rows are numbered by
   `file_row_number` (Parquet, read in place) or `rowid` (other files, which are tables).
2. `src/match/result.ts` (new, DOM-free): `MatchResult` runs those steps on DuckDB, one at a time,
   and stops when it is closed.
3. `src/match/sql.ts`: the three whole-row queries stay as they are, as the reference (D4). The
   checks' comparison is split into two functions so both ways share it; `differSql` moves here
   from `main.ts`.
4. `src/filter/engine.ts`, additions only: `numberedRows` (how to read rows by number) and
   `csvFrom` (any SELECT as CSV, header optional). Filter rows doesn't use them.
5. `src/match/main.ts`: run through `MatchResult`; status steps, download progress, size on the
   button, plain messages; a changed file or setting closes the result.
6. `src/match/big-workbook.ts` and `big-excel-worker.ts` (new): big Excel files, a piece at a time.
   After 0018: its circles, gap and groups are drawn from the pairs (`differ` split in amounts and
   the rest), and the amounts of a big result are sorted in their own table (D8).
7. Tests in `tests/acceptance/0009-match-10m/` (rows 1 to 4 and 6 to 8), reusing 0007's `duck.ts`.
8. Evidence in Chromium on the built site: two generated 10M-row files on this branch and on main
   (row 5), and main against this branch on small files (row 9).

No change to dependencies, the CSP, the service worker or any shared page.
