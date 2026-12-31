# Plan: 0017-ui-fixes

1. `src/filter/engine-file.ts` (new): `fetchEngine`, `OpenError` (moved, still exported by `engine.ts`) and
   `EngineError`. `src/filter/engine.ts`: `boot` fetches DuckDB's wasm and worker first (D1).
2. `src/ui/retry.ts` (new): the "Try again" button. Used by `src/filter/main.ts` and `src/match/main.ts`,
   which also stop showing the read time.
3. `src/match/sql.ts`: `differenceExpr`, A minus B (D2), used by `differSql` in `src/match/main.ts`.
4. `src/style.css`, `src/filter/filter.css`, `src/match/match.css`: tool page width and margins (D3),
   `--control`, one "Save as" border, neutral duplicate note, home picture aligned to the top (D5).
5. `combine.html`, `src/main.ts`, `src/style.css`: folded save bar and one-row type picker (D4).
6. Checks: acceptance tests, `npm test`, `npm run build`, `gate.py`, `check.cjs`, and 0015's `check.cjs`.
