# Spec: 0013-browser-checks

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0013-browser-checks`) -> done -->

## Decisions

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Where it lives | `tests/browsers/`, with its own `package.json` pinning Playwright 1.63.0 | The site's own dependencies stay as they are |
| D2 | Browsers | Chromium (control), Firefox and WebKit from Playwright 1.63.0, plus Firefox 128 and WebKit 18.0 from Playwright 1.46.1 | The newest builds hide breaks that people on last year's browser meet |
| D3 | What is tested | The built site from a small static server that can go offline and can publish "a new version" | The CSP and the service worker only exist in the build |
| D4 | Right answers | Worked out in plain JavaScript from the rows the files were written from; downloads are read back with readers that aren't the site's | A shared bug can't hide |
| D5 | Known breaks | Listed in `lib/known.mjs` with the expected error. The run fails if one passes, or fails differently | Useful as a regression check |
| D6 | Repeats | A check behind a reported break runs at least three times in every browser, Chromium included; the rest at least once. The command's own default is three for everything | One failure proves little. Three runs of everything take over an hour, which this shared machine couldn't spare for the first report |

## Behaviour
1. `node run.mjs` in `tests/browsers/` builds the site if there is no build, writes its test files, runs
   every check in every browser, and writes `report/results.json` and `report/REPORT.md`. It exits
   with an error if any check is not as expected.
2. Filter: CSV, Parquet, JSON, JSON Lines and Excel; seven conditions; CSV, Excel and JSON downloads
   compared in full; 1,000,000 rows of CSV and Parquet; bad files; dropping; keyboard.
3. Match: add details, compare and reconcile; untidy keys; CSV against CSV, Parquet and Excel; CSV and Excel
   downloads and the reconcile report; 1,000,000 rows against 700.
4. Combine: PDFs reordered three ways, thumbnails and page strips, JPEG with EXIF, PNG, HEIC, four encrypted
   PDFs, CSVs with differing headers, workbooks, a broken file, dropping.
5. Pages: console errors, CSP, requests to other sites, service worker, offline, a restarted browser offline,
   the update bar, the demo and its video, phone width in light and dark, reload and Back.
6. A cell is "works", "known break", "not testable" (the build can't do it) or "broken"; if repeats disagree it is "mixed", and the report
   lists it under "Failed at times, cause not found" with all its runs counted.

## Edge cases
- A browser build that lacks something real Safari has: named in `lib/columns.mjs` and in the report,
  and never reported as an app bug.
- A known break also causes page errors in other checks: those errors, and only those, are ignored there.

## Acceptance tests
Fast Vitest tests in `tests/acceptance/0013-browser-checks/`. They read the committed report and need no browser.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given the report's JSON, every check ran in every browser (three times or more for those behind a break), every tool is covered, nothing is missing or broken, and a check that failed only at times is named as such | `report.test.ts` "covers every tool…" |
| 2 | Every check named in the code is in the JSON | `report.test.ts` "has a row for every check…" |
| 3 | `REPORT.md` is what the JSON, the known breaks and the notes render to | `report.test.ts` "is rendered from…" |
| 4 | Every known break has an error, a cause at a line that exists, a fix, and either passes in Chromium or says that Chromium has it too | `report.test.ts` "explains every known break" |
| 5 | A known break that passes, or fails with another error, is flagged | `report.test.ts` "flags a known break…" |
| 6 | The report says what Playwright's builds don't prove and lists checks by hand | `report.test.ts` "is plain about…" |
| 7 | The folder pins its dependencies, holds nothing Vitest or tsc would pick up, and the root package is untouched by it | `isolation.test.ts` |

## Open questions
1. Should the app bugs become changes now? Recommended: yes, PDF previews first (a two-line change).
2. Which browser versions should blobsmash promise to support? Recommended: Safari 16.4 and later for
   the tools (nothing older has what the workers need), stated in the README once the previews are fixed.
3. Should CI run this? Recommended: yes, nightly and on demand, one repeat; the job is in the PR text.
