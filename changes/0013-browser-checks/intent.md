# Intent: 0013-browser-checks

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-23

Drafted by an agent from the owner's request: "Safari and Firefox checks (new test folder): run
Filter, Combine and Match in Playwright's WebKit and Firefox, and report what breaks."

## Problem
Every check of blobsmash so far ran in Chrome. People also open it in Safari and Firefox, and
nobody knows whether Filter rows, Match two files and Combine work there. The tools lean on
features that browsers differ in: WebAssembly exceptions, workers, reading files from workers,
canvas, the service worker.

## Outcome
- One command runs the three tools in Playwright's Firefox and WebKit, with Chromium as the
  control, against the built site, and writes a report.
- The report says, for every tool in every browser, what works and what breaks. Each break comes
  with the exact error, its cause in the code, how sure we are and a suggested fix.
- Known breaks are expected failures, and the run says so when one starts to work.
- The report is plain about what Playwright's builds can't show about real Safari, and lists what
  to try by hand on a Mac and an iPhone.

## Out of scope
- Fixing the app: each fix is its own change.
- A CI job: `.github/` needs its own change. The PR proposes one.

## Constraints
- `src/`, the root `package.json` and the lock file don't change; `npm test` and the type check
  don't notice the new folder.
- Browser builds and generated data are never committed.
