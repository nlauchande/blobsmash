# Plan: 0019-find-rows-layout

1. `src/filter/amounts.ts` (new): `showNumbers`, free of page code. It works on the digits as text, so nothing
   is rounded.
2. `filter.html`: the columns move into a fold-out after the conditions; Excel and JSON become plain buttons.
3. `src/filter/find.css` (new), loaded by Find rows only: the two columns, the small headline, the table
   height. `filter.css` is shared with Match and Predict a column, so it only loses what Find rows alone used.
4. `src/filter/main.ts`: `is-open` on the page while a file is open, the last line of a condition kept with its
   remove button, amounts in the table, no time taken.
5. `changes/0019-find-rows-layout/check.cjs` (rows 4 to 9).
6. Checks: acceptance tests, `npm test`, `npm run build`, `gate.py`, `check.cjs`, and 0017's.

## Risks
- The table height depends on the height of what is above and below it. `check.cjs` measures it at 1280 × 800.
- The result stays in view while a long list of conditions scrolls (it sticks to the top of the window).
