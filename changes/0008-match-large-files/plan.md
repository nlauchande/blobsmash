# Plan: 0008-match-large-files

1. `src/match/sql.ts`: `keyExpr` drops all spaces when cleaning (D1); new `keySummarySql` (D3). `match.html`: checkbox wording.
2. `tests/acceptance/0008-match-large-files/summary.test.ts` (rows 1–2), reusing 0007's `duck.ts`.
3. `src/match/main.ts`: `bestKey` uses the summary and skips data tries above 2M rows (D2);
   `summaryOf` remembers summaries, cleared when a file opens; count box busy text; status line
   while looking for a key; plain out-of-memory message. `match.css`: `.mx__note.is-busy`.
4. Checks: `npm test`, `npm run build`, `gate.py test/check/pr-check`; Playwright on Natu's 10M
   files and the 0007 flow.
