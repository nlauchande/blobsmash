# Spec: 0009-match-10m

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0009-match-10m`) -> done -->

## Decisions

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | What a match keeps | Only which rows pair up: A's row number, B's row number and the group (plus, for reconcile, the columns that failed). Whole rows are read back from the files only for the preview, the tiles' sums and downloads | Tested in Node on Natu's files: the pairs take 14 s and fit; the whole-row result fails at 3.1 GB |
| D2 | Downloads | Written in slices of 500,000 rows, in the same order as today, and joined into one file | Keeps memory flat however big the result |
| D3 | Very large CSVs | Allowed; above 1 GB the download button says the size first ("about 1.9 GB") | A 17M-row compare is about 2 GB of CSV |
| D4 | Old SQL | `lookupSql`, `compareSql` and `reconcileSql` stay as the reference; the new pair-based queries must give the same rows on small files | Keeps 0007's tests meaningful |

## Behaviour
1. Running a match builds the pairs table (D1), then shows the tiles from it. The status line
   says what is happening ("Pairing 20,000,000 rows…", "Adding up…").
2. The preview shows the first 100 rows of the chosen group, read back from both files.
3. Reconcile totals and each group's contribution are summed from the files through the pairs.
4. Downloads (CSV, Excel, the reconcile report) are written in slices (D2) and match today's
   output on small files exactly.
5. Out of memory is still caught with the plain message from 0008, now only for truly huge files.

## Edge cases
- Excel: groups over 1,048,575 rows are cut with a note, as today.
- Files with no rows matching: all rows in "only A" / "only B" (or "not found").
- Changing a file or a setting clears the pairs table.

## Acceptance tests
| # | Given / when / then | Test |
|---|---|---|
| 1 | On the 0007 test tables, the pair-based add details (first match and repeat) gives exactly `lookupSql`'s rows in order | `pairs.test.ts` |
| 2 | Same for compare two lists vs `compareSql` | `pairs.test.ts` |
| 3 | Same for reconcile vs `reconcileSql` (status and failed columns) | `pairs.test.ts` |
| 4 | Writing a result in slices of 2 rows gives the same CSV as writing it at once | `slices.test.ts` |
| 5 | Natu's two 10M-row files in Chrome: all three goals finish; compare shows 3,000,000 in both on `id_number` ↔ `national_id`; CSV download completes | Playwright evidence in the PR (too slow for the suite) |

## Open questions
- How long the 17M-row CSV takes to write in the browser (minutes?), and whether to offer
  "download only this group" as the default for big results.
