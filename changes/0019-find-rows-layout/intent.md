# Intent: 0019-find-rows-layout

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
In Find rows, the conditions and the rows they pick are stacked. This is step 3 of the UI review of
31 December 2026.

1. On a 1280 × 800 screen the headline, the file and the conditions come first, so only the first rows
   of the result are in view and the download buttons are not.
2. Amounts read 45605.57, which is hard to scan down a column.
3. Excel and JSON downloads look like links beside one real button.
4. The headline and the introduction keep their full size after a file is open.

## Outcome
- On a laptop, the conditions are on the left and the matching rows on the right, both in view with the
  download buttons.
- Amounts have thousands separators on the page. Downloads are exactly as today.
- All three downloads are buttons.
- On a phone everything stays in one column, and the page never scrolls sideways.

## Out of scope
- New colours and the heading font (0020). This change uses today's colours.
- New kinds of condition, saved filters, and adding a condition by clicking a column.
- The layout of Match, Combine and Predict a column, which share some of the same styles.

## Constraints
Files never leave the browser. No new dependency, no request to another site, no change to the
Content-Security-Policy. Offline use keeps working. Approved acceptance tests stay unchanged.
