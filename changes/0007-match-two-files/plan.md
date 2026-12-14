# Plan: 0007-match-two-files

Status: done (kept true to what was built)

1. `src/match/sql.ts` (lookup, compare, reconcile, match counts, duplicate keys, B column
   names) and `src/match/suggest.ts` (key suggestions), pure, reusing `quoteIdent`/`quoteText`.
   `sql.test.ts` and `suggest.test.ts` pass in DuckDB's Node build.
   - B columns are renamed with DuckDB variables and `COLUMNS(getvariable(...)) AS '\1'`, so
     the SQL does not need A's column list; placeholder columns keep each regex non-empty.
   - Suggestions got a "both key-like" rule (score 40) so `reference` ↔ `invoice_no` is offered.
2. `src/filter/engine.ts`: `Engine` takes a table name (default `data`, so Filter rows is
   unchanged). Every engine shares the one DuckDB that `boot()` starts, so tables `a` and `b`
   can be joined. File names are per table, and an engine drops only its own files. New
   helpers: `rows(sql)`, `previewOf(table, limit, where)`, `csvOf(table, where)`.
3. `match.html`, `src/match/main.ts`, `src/match/match.css`, `src/match/excel-worker.ts`:
   - two slots (drop two files: bigger is A), swap, sheet picker for Excel;
   - three goals; key rows with live match counts and duplicate warnings; key cleaning toggle;
   - the best key is chosen among the top suggestions by matched rows minus duplicate rows;
   - lookup options (columns to bring, repeat on duplicate B keys); reconcile checks
     (number within an amount, date within days, text exactly), laid out as a grid row;
   - result tiles per group, totals and the gap explained by the groups (reconcile), a
     "differ" view with one row per failed check, CSV download, and an Excel report
     (Summary sheet plus a sheet per group) written in a worker.
4. Home: Match is the second row; Vite input `match`; `match.html` precached. The approved
   0006 `home.test.ts` edit (3 rows) is made and logged in `.sdlc/acceptance-edits.jsonl`
   (by running the hook by hand, since it is not active in cloud sessions).
5. Checks: `npm test`, `npm run build`, `python scripts/gate.py test`, `check`, `pr-check`;
   Playwright flows (lookup, compare, reconcile, mobile) and a 1M × 100k timing run.

## Open questions (carried from the spec)

- Many-to-one reconciliation (e.g. one payment for several invoices) is not handled: such keys
  land in "Duplicate keys".
- Fuzzy matching of names is left for later.
