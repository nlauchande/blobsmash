# Intent: 0017-ui-fixes

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-31

## Problem
The UI review of 31 December 2026 found faults on the live tool pages:

1. If the 8 MB query engine fails to download while the browser is online, Find rows and Match say
   "Opening…" or "Reading…" for good. There is no error and no way to try again except reloading.
2. Find rows and Match are 704 px wide on a 1280 px screen. `filter.css` asks for 64rem (1024 px), but
   the site-wide 44rem limit on `main` wins. In a reconcile, the difference column is cut off.
3. Reconcile shows the gap as A − B, but the "differ" table shows B − A, so the signs disagree.
4. On a phone, Combine's save bar covers almost the whole file list.
5. Smaller faults: the "Save as" box is drawn twice, tool pages sit further in than the logo on a phone,
   the home page has a hole between headline and text, control borders are very faint, the duplicate-key
   note looks like an error, and "read in 7.9 s" mostly measures the engine loading.

## Outcome
- A failed engine download shows a plain message and a "Try again" button that works without a reload.
- On a 1280 px screen the reconcile sample shows every column, including the difference.
- One sign convention, A − B, on the page and in the downloads.
- On a 390 × 844 phone, the first file added to Combine can be seen above the save bar.
- The smaller faults above are gone.

## Out of scope
- The new look (colours, heading font, task pictures), the circles and gap breakdown in Match, the
  side-by-side Find rows layout, and dropping files on the home page. They follow as separate changes.
- Splitting "differ" into amounts and dates. It belongs with the new Match results.
- The third-JSON-file memory error noted in 0015.

## Constraints
Files never leave the browser. No new dependency, no request to another site, no change to the
Content-Security-Policy. Offline use keeps working. Approved acceptance tests stay unchanged.
