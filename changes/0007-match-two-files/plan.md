# Plan: 0007-match-two-files

Written in full after the intent and spec are approved. Expected steps:

1. `src/match/sql.ts` and `src/match/suggest.ts` (pure, reuse `quoteIdent`/`quoteText`), until
   `sql.test.ts` and `suggest.test.ts` pass in DuckDB's Node build.
2. Engine: let the Filter rows engine load a file into a named table (`a`, `b`) in one DuckDB.
3. `match.html` + `src/match/main.ts` + `match.css`: slots, goals, keys, counts, warnings,
   result groups, downloads (reusing the Excel writer for the multi-sheet reconcile report).
4. Home row (second), Vite input, precache; the approved 0006 test edit, logged.
5. `npm test`, `npm run build`, `python scripts/gate.py test`; Playwright flows and the
   1M × 100k timing; PR.
