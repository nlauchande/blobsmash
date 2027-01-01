# Intent: 0024-few-values

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
*Approved by Natu on 2027-01-01, on the decision card in the project thread.*

**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
Find odd rows treats a number column with 20 or fewer different values (a short price list, star ratings)
as a list of categories. Seen that way, 5,000 is no odder than 510: both are just another value. So one
badly wrong price in a small file may come first in the list while the page says "No row stands out", or
even come after rows that are fine. Found on the live site, just after 0022 went out.

## Outcome
- One price that is ten times too big or too small comes first and is counted as standing out.
- Files without such a mistake get no more rows that stand out than today.

## Out of scope
- Wrong prices that are another price from the same list. They are judged as today.
- Anything else about Find odd rows, and its weakness with wrong categories.

## Constraints
No new dependency, no request, no change to the page or its words.
