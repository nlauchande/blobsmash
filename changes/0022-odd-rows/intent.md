# Intent: 0022-odd-rows

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
*Approved by Natu on 2027-01-01, in the project chat, with all the open proposals.*

**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
People who look after payments, stock or customer lists need to catch mistakes in them: an amount with
the decimal point in the wrong place, a purchase filed under the wrong category. Sorting a column finds
the biggest amount, not the amount that is wrong *for that supplier*. Few people know in advance which
rule to check, so Find rows doesn't help either.

This is step 3 of the local ML plan Natu approved on 1 January 2027.

## Outcome
- Someone opens one file and gets its oddest rows first, each with a reason they can check.
- Nothing to set up: no column to pick and no examples of mistakes needed.
- They download the file with the reasons added, or only the odd rows.
- The page never says a row is wrong. It says the row is worth a look.

## Out of scope
- Repeated rows and duplicate payments, blank cells, misspelt names, and totals that don't add up.
- Comparing with an earlier file, and marking rows as fine so they are skipped next time.
- Odd rows in free text, images or dates.

## Constraints
Files never leave the browser. No new dependency, no request to another site, no change to the
Content-Security-Policy. Offline use keeps working. Reuses the trees in `src/learn/` unchanged.
