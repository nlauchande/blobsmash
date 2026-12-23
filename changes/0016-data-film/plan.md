# Plan: 0016-data-film

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Reading and cleaning: `values.ts`, `read.ts`, `model.ts`.
2. Finding and checking: `findings.ts`, tuned on `tests/film/dev-sets.ts` only.
3. Facts and script: `facts.ts`, `story.ts`.
4. Freeze the rules, then write the held-out files and run them once. See `results.md`.
5. The painter, looked at with `frames.mjs` and `stand-in.py`, as there is no browser here.
6. Player, voice, saving, worker and page.
7. Break the code on purpose, once per main check, and see a test fail.
8. A second reader tries to fool it. Each fix has a test in `tests/film/second-read.test.ts`.

## Files touched
- New: `film.html`, `src/film/*`, `tests/film/*`, `tests/acceptance/0016-data-film/*`,
  `changes/0016-data-film/*`
- Changed: `vite.config.ts`, one line, so the page is built. The service worker lists every built
  file by itself, so it needed nothing.

## Risks
- **Nobody has seen it in a browser.** Layout, words and wiring are tested with stand-ins. Fonts,
  smoothness, sound, recording and touch are not.
- The saved web page carries the painter's code as text (`makePainter.toString()`). A build step that
  moves something out of that function would break it. `check-minified.mjs` runs a minified copy.
- The rules were tuned on files made by the same hand that wrote them. Real files will be stranger.
