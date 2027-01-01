# Plan: 0021-save-model

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. `src/learn/saved.ts`: `pack` and `unpack`, pure, with every part of a file checked.
2. `worker.ts` and `protocol.ts`: `save` and `open`. Files are read and checked off the main thread.
3. `learn.html`, `main.ts`, `learn.css`: the save card, "Open a saved model", and the card of an opened one.
4. `check.cjs`: rows 8 to 11 on the built site.

## Files touched
- New: `src/learn/saved.ts`, `changes/0021-save-model/*`, `tests/acceptance/0021-save-model/*`
- Changed: `src/learn/` (`worker.ts`, `protocol.ts`, `main.ts`, `learn.css`), `learn.html`, `README.md`
- Types and ways in only, no change to how a model learns: `encode.ts`, `trees.ts`, `metrics.ts`, `sql.ts`,
  `advise.ts`

## Risks
- A file made to break the page. `unpack` copies checked values into fresh objects, and a tree's branches
  can only lead to later nodes, so nothing loops.
- A saved model that guesses differently. Compared exactly in the tests, and by downloads in the browser.
