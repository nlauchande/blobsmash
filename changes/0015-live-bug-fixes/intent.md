# Intent: 0015-live-bug-fixes

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-23

## Problem
Two bugs on the live site, found while checking changes 0009 to 0014:

1. **Opening a second Parquet file in the same tab.** Filter rows can show the first file's rows
   under the second file's name, with no error, or fail to filter or download. Match two files has
   the same bug: after replacing a file, or swapping A and B, it stays on "Matching…".
2. **Match, reconcile, "differ".** "Download CSV" always fails with a "Parser Error".

## Outcome
- Whichever files are opened in a tab, and in whatever order, Filter and Match read the file that is
  named on the page, on screen and in downloads.
- The "differ" group downloads as a CSV with the rows the page shows.

## Out of scope
- Any other change to Filter or Match, including the JSON problem under "Open questions" in the spec.
- Merging or deploying.

## Constraints
Files never leave the browser. No new dependency, network call or change to the
Content-Security-Policy.
