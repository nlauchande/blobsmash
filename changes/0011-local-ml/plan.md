# Plan: 0011-local-ml

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Compare engines on public datasets with one shared split (`evidence/`), then pick one.
2. The model, DOM-free, in `src/learn/`: `random.ts`, `limits.ts`, `frame.ts` (typed columns, CSV
   reader), `split.ts`, `encode.ts` (bins and scaling, fitted on training rows), `trees.ts`
   (boosted trees), `linear.ts` (ridge and logistic), `metrics.ts`, `train.ts` (choose, fit, test,
   importance, leak check, predict).
3. `sql.ts` (measure columns, sample rows, read a second file, join guesses) and `advise.ts`
   (suggestions, warnings and messages in words), both pure.
4. `worker.ts` and `protocol.ts`: training and predicting off the main thread. Cancelling ends the
   worker.
5. `learn.html`, `main.ts`, `learn.css`; one Vite input line; a short README section.
6. Acceptance tests; then drive the built site in Chromium: classification, regression, second
   file, downloads checked with Python, offline, requests logged, timings, screenshots.

7. The home page row, after approval: `index.html` and the earlier tests named in the spec.
8. Optional (D7): `tools/pwa.ts` lists the page's own files apart, `src/sw.ts` keeps them once the page
   asks (`keepForOffline` in `src/pwa.ts`). `changes/0011-local-ml/check.cjs` checks it in a browser.

## Files touched
- New: `learn.html`, `src/learn/*`, `tests/acceptance/0011-local-ml/*`, `changes/0011-local-ml/*`
- Shared: `vite.config.ts` (one line), `README.md` (one section), `index.html` (one row)
- Used, not changed: `src/filter/engine.ts`, `src/filter/query.ts`, `src/match/excel-worker.ts`,
  `src/match/match.css`, `src/format.ts`, `src/pwa.ts`
- Changed for step 8: `tools/pwa.ts`, `src/sw.ts`, `src/pwa.ts`
- Not needed: `package.json`

## Risks
- Our own trees could be wrong in ways nobody notices. Scores are checked against scikit-learn on
  the same split, and the page's numbers are recomputed with scikit-learn's metrics.
- Something about the test rows leaks into training. Encoders are fitted per fold; a test trains on
  random answers and expects a coin toss.
- A second file read differently by DuckDB (only "F" becomes false). Handled in `knownAs`, tested.
