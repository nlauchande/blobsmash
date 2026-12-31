# Intent: 0018-match-results

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-31

## Problem
After a match, the answer is hard to find. This is step 2 of the UI review of 31 December 2026.

1. The result sits under the whole setup. On a 1280 × 800 screen the setup still fills most of the view.
2. Reconcile says "179 differ" for the sample bank and ERP files. Only 19 of those have a different
   amount; 160 differ by date alone. Of the first 100 rows listed, 95 are about dates.
3. The gap (-252,037.83) is given as a sum to read through, not as an answer: 15 rows that are only in
   the ERP file explain most of it.

## Outcome
- After a match, the result is at the top of the page and the setup is one line with "Change setup".
- Compare and Reconcile show the two files as two overlapping circles with the counts inside.
- Reconcile says which file is lower and by how much, names the main cause, and lists every part.
- Different amounts are a group of their own and are listed first, largest difference first.

## Out of scope
- New colours, background and heading font for the whole site, the home page, and the Find rows layout.
- "Add details": it gets the folded setup, but no circles, because nothing is being compared.
- Many-to-one reconciling, near-name matching, and matching 10M-row files (0009).

## Constraints
Files never leave the browser. No new dependency, no request to another site, no change to the
Content-Security-Policy. Offline use keeps working. Approved acceptance tests stay unchanged.
