# Plan: 0013-browser-checks

## Steps
1. `tests/browsers/lib/`: static server, test data, readers for downloads, page drivers, the rule for known breaks.
2. `tests/browsers/checks/`: Filter, Match, Combine, pages, browser features.
3. Run in Chromium, then Firefox and WebKit. Reproduce each failure on its own, compare with Chromium, and sort it
   into app bug, limit of the build, or mistake in the check.
4. Try each suggested fix in a scratch copy of the site, to be sure of the cause. `src/` stays as it is.
5. `run.mjs` and `lib/report.mjs`: one command, JSON and markdown. Run everything, then the checks behind each break until they have three runs in every browser; commit the report.
6. Acceptance tests, README, and proof that `npm test` and `tsc` don't see the folder.

## Files touched
- New: `tests/browsers/`, `tests/acceptance/0013-browser-checks/`, `changes/0013-browser-checks/`
- No shared file is touched.

## Risks
- Playwright's builds aren't the real browsers: the report says so and lists checks by hand.
- The committed report ages: it names its commit, date and browser versions.
