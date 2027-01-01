# Spec: 0019-find-rows-layout

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0019-find-rows-layout`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | When there are two columns | From 960 px wide. The left one is 328 px, and the page grows from 1024 to 1152 px | Below that the table gets too narrow |
| D2 | Order on the left | File, conditions, then the list of columns. **The review's picture had the columns above the conditions** | A file with 60 columns would push the conditions out of view |
| D3 | The list of columns | Folds under "4 columns". Open on a wide screen, where a long list scrolls by itself; closed on a phone | The column picker in each condition lists them too |
| D4 | Which numbers get separators | Columns where a shown value has decimals. **Whole numbers stay as they are** | A year, an account or an invoice number must not become 2,026 |
| D5 | The time taken ("11 ms") and the orange count | Removed; the count is in the text colour | As in the review. Orange comes to mean file A in 0020 |

## Behaviour
1. **Before a file is open**, the page is as today.
2. **Once a file is open**, the headline shrinks and the introduction goes away. "Open another file" stays
   with the file name.
3. **Wide screens:** file, conditions and columns on the left; the count, the rows and the downloads on the
   right. The rows scroll inside their own box, which is as tall as the window allows, so the downloads
   stay in view.
4. **Narrow screens:** one column in the order file, conditions, columns (closed), result.
5. **A condition** is three lines: column, comparison, value with its remove button.
6. **Amounts** (D4) are shown with separators in the person's own format, all with as many decimals as the
   longest one in the column. Hovering shows the value as it is in the file.
7. **Downloads:** "Download CSV" is the main button; "Download Excel" and "Download JSON" are plain buttons.
   The files hold the same bytes as today.

## Edge cases
- Blank values stay blank. Values that aren't plain decimals (1e-7, NaN) are shown as they are.
- Long decimals are never rounded, and very large ones keep every digit.
- Negative amounts use a minus sign (−).
- If no rows match, the count says 0, the table keeps its header and the downloads are off, as today.
- "Show query" opens inside the left column and wraps.
- An engine that can't be loaded: the message and "Try again" are as in 0017, with the full headline.

## Acceptance tests
Rows 1 to 3 map to tests in `tests/acceptance/0019-find-rows-layout/`. Rows 4 to 9 need a laid-out page, so
`changes/0019-find-rows-layout/check.cjs` will check them in a browser on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given amounts of different lengths, when a column is shown, then it has separators and equal decimals | `amounts.test.ts` |
| 2 | Given whole numbers such as 2026 or 10105, then they are unchanged | `amounts.test.ts` |
| 3 | Given blanks, odd values and amounts with many digits, then none is lost or rounded | `amounts.test.ts` |
| 4 | Given a 1280 × 800 screen and the sample bank file, when rows over 40,000 are picked, then the condition, the count, ten rows and all three downloads are in view at once, side by side | `check.cjs` wide |
| 5 | Given a file with 60 columns, then the conditions are still in view | `check.cjs` columns |
| 6 | Given a 390 px phone, then there is one column in the order above and no sideways scroll | `check.cjs` phone |
| 7 | Given three conditions, or "between", then each remove button is beside its own value | `check.cjs` rules |
| 8 | Given the same conditions, then the CSV, Excel and JSON hold plain numbers, as before this change | `check.cjs` downloads |
| 9 | Given Match and Predict a column, then their layout is as before | `check.cjs` others |

## Open questions
None.
