# Plan: 0014-detective

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. `eval/kit.ts`, `eval/heldout.ts`, `eval/dev.ts`: made-up messy folders with known answers. The
   held-out templates are written before any rule, and not run until step 6.
2. `src/detective/read.ts`, `values.ts`, `kinds.ts`, `subject.ts`, `clean.ts`, `joins.ts`: pure rules
   and SQL builders. `investigate.ts` runs them given any way to run SQL.
3. Acceptance tests, on the same DuckDB in Node.
4. Page: `detective.html`, `main.ts`, `read-worker.ts`, `files.ts`, `words.ts`, `report.ts`, CSS.
5. Built site in Chromium: end to end, a real folder drop, offline, request log, screenshots, one
   150,000-row file (`evidence/`).
6. Measure on development folders and two public ones (Jaffle Shop, nycflights13) and fix rules.
   Freeze. Run held-out and Northwind once each (`eval/run.mjs`, `eval/real.mjs`). Raw results go in
   `raw/`, and `eval/report.mjs` writes `results.md` from them. The public files are not committed.

## Files touched
- New: `detective.html`, `src/detective/*`, `tests/acceptance/0014-detective/*`,
  `changes/0014-detective/*`.
- Shared: `vite.config.ts` (one line, the page's entry), `README.md` (one section).

## Risks
- **A cell changed wrongly.** The worst outcome. Counted separately in `results.md`; every step can be
  switched off and originals are never written to.
- **Rules that fit only my own test folders.** The held-out set helps a little, but the same agent
  wrote both. Said plainly in the results.
- **Big folders.** Everything is held in DuckDB's memory twice (as read and cleaned).
