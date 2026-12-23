# Plan: 0012-talk-with-your-data

## Steps
1. Eval set first (`tests/ask-eval/dev.ts`, `held-out.ts`), committed before any model was run.
2. Pure code with no model in it: `dates.ts`, `mentions.ts`, `plan.ts`, `wire.ts`, `link.ts`,
   `interpret.ts`, with acceptance tests.
3. Eval runner in a real browser through the shipped runtime. Tune on `dev.ts` only. *Drift: tuning
   moved more of the work from the model to our code than planned (`mentions.ts`, `fillIn` in
   `wire.ts`), because small models got comparisons, "not" and grouping wrong.*
4. The page (`ask.html`, `main.ts`, `ask.css`), the model store (`store.ts`) and runtime (`llm.ts`).
5. `tools/fetch-model.mjs` for site owners. `tools/pwa.ts` leaves the runtime's wasm and weights out
   of the precache.
6. Held-out eval once, at the end. Then the built site end to end in Chromium
   (`evidence/e2e.mjs`), screenshots, PR.

## Files touched
- New: `ask.html`, `src/ask/`, `tests/ask-eval/`, `tests/acceptance/0012-talk-with-your-data/`,
  `tools/fetch-model.mjs`, `changes/0012-talk-with-your-data/`
- Shared: `vite.config.ts` (one input), `package.json` and lock (one dependency, one script),
  `tools/pwa.ts` (two skip rules), `.gitignore`, `README.md`
- Not touched: `index.html`, `src/sw.ts`, `src/filter/`

## Risks
- The model misreads a question. Shown as a sentence and pickers before anything runs; dates, numbers
  and values it left out are pointed out.
- The model is slow without a graphics card. Measured, and said on the page.
- The site's size on GitHub Pages if the owner hosts weights there.
