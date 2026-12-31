# Plan: 0018-match-results

1. `src/match/sql.ts`: `differGroupExpr` (D1), `largestFirstExpr`, and `differSql` moved here from `main.ts`,
   one query per group. The amount list has an "also differs" column, so a row that fails on both amount
   and date doesn't lose the date fault by being listed once.
2. `src/match/gap.ts` (new): `explainGap`, free of page code.
3. `src/match/circles.ts` (new): the SVG picture (D3, D4). `src/style.css`: `--both`, `--on-both`, `--on-indigo`.
4. `match.html`, `src/match/main.ts`, `src/match/match.css`: setup line and folding, gap panel, group
   buttons, amounts formatted and right-aligned, Excel sheets per group (D5).
5. `changes/0018-match-results/check.cjs` (rows 5 to 9).
6. Checks: acceptance tests, `npm test`, `npm run build`, `gate.py`, `check.cjs`, and 0015's and 0017's.
