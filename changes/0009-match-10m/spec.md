# Spec: 0009-match-10m

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0009-match-10m`) -> done -->

## Decisions

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | What a match keeps | Only which rows pair up: A's row number, B's row number and the group (plus, for reconcile, the columns that failed). Whole rows are read back from the files only for the preview, the tiles' sums and downloads | Tested in Node on Natu's files: the pairs take 14 s and fit; the whole-row result fails at 3.1 GB |
| D2 | Downloads | Written in slices of 500,000 rows, in the same order as today, and joined into one file. The pieces are browser Blobs, which Chrome can keep on disk. A result of at most 500,000 rows is one slice: it is read back once and kept, so small files behave as today | Keeps memory flat however big the result |
| D3 | Very large CSVs | Allowed; above 1 GB the download button says the size first ("about 1.9 GB") | A 17M-row compare is about 2 GB of CSV |
| D4 | Old SQL | `lookupSql`, `compareSql` and `reconcileSql` stay as the reference; the new pair-based queries must give the same rows on small files | Keeps 0007's tests meaningful |
| D5 | Keys that repeat in both files | When keys repeat on both sides, the number of result rows is worked out first. Over 50,000,000, the match is refused with the number and what to do | Matching two 10M-row files on a town would give trillions of pairs |
| D6 | Big Excel files | Over 200,000 rows in all, the workbook is written a piece at a time in its own worker. The values are the same; text is stored in the cells instead of in a shared list | The writer used so far holds every cell in memory, which a report of several million-row sheets can't |
| D7 | Reading Parquet in Match | A column of a row group is read in one go, and nothing read is cached. B's rows are read for several slices at once, up to 1,000,000 | Measured in Chromium on a 480 MB file: reading back 100 scattered rows made 12,272 small reads and took 16.2 s; now 11 reads and 4.8 s. Only Match changes this setting, not Filter rows |
| D8 | Different amounts of a big result (since 0018) | Over 500,000 result rows, the failed number checks are put in order in a small table of their own (row numbers only), made when that group is first shown | 0018 lists them largest difference first, and slices can only follow an order that is known beforehand |

## Behaviour
1. Running a match builds the pairs table (D1), then shows the tiles from it. The status line
   says what is happening ("Pairing 20,000,000 rows…", "Adding up…", "Reading the first rows…").
2. The preview shows the first 100 rows of the chosen group, read back from both files.
3. Reconcile totals and each group's contribution are summed from the files through the pairs.
4. Downloads (CSV, Excel, the reconcile report) are written in slices (D2) and match today's
   output on small files exactly. The button counts up ("Preparing… 35%") when there is more
   than one slice.
5. Out of memory is still caught with the plain message from 0008, now only for truly huge files.

## Edge cases
- Excel: a sheet holds 1,048,575 rows. As today, a longer lookup or comparison can't be
  downloaded as Excel; the line under the preview now says why. In the reconcile report, longer
  groups are cut, and the Summary sheet now says so (today they are cut silently).
- Files with no rows matching: all rows in "only A" / "only B" (or "not found").
- Changing a file or a setting clears the pairs table. A download still running stops and says so.
- A CSV the browser can't hold (Chromium keeps at most about 2 GB in a private window, where it can't use
  the disk): the page checks before saving and says so, instead of a download cancelled in silence.
- The list of other differences (dates, text) keeps A's order in results over 500,000 rows; DuckDB may group a
  shorter one by which checks failed. Equal amounts can come in another order than on main.
- Files with a column called `rowid` or `file_row_number`, the names DuckDB numbers rows by: the
  rows are counted instead.
- Column names on both sides, or named `status`, `found_in` or `failed`: named exactly as today,
  because the result's columns are taken from the reference query itself.

## Acceptance tests
| # | Given / when / then | Test |
|---|---|---|
| 1 | On the 0007 test tables, the pair-based add details (first match and repeat) gives exactly `lookupSql`'s rows in order | `pairs.test.ts` |
| 2 | Same for compare two lists vs `compareSql` | `pairs.test.ts` |
| 3 | Same for reconcile vs `reconcileSql` (status and failed columns) | `pairs.test.ts` |
| 4 | Writing a result in slices of 1, 2 and 7 rows gives the same CSV as writing it at once, for every goal and group | `slices.test.ts` |
| 5 | Two synthetic 10M-row Parquet files shaped like Natu's (3,000,000 people in both) in Chromium, on the built site: all three goals finish and show tiles, totals and a preview; compare shows 3,000,000 in both on `id_number` ↔ `national_id`; every row of the CSV download is right, checked with native DuckDB. The same on Natu's own two files: run on 2026-12-31, after 0018 was merged in | Playwright evidence in the PR (too slow for the suite) |
| 6 | Reconcile's sums per group are the same, to the last bit, as over the whole-row result | `pairs.test.ts` |
| 7 | A key that would give too many rows is refused before it is matched; closing a result frees its pairs and stops its download | `pairs.test.ts` |
| 8 | A workbook written a piece at a time has the same cells as one written at once, and stops at the sheet's limit | `slices.test.ts` |
| 9 | Small files: tiles, previews, CSVs and Excel files from main and from this branch are identical | Playwright evidence in the PR |
| 10 | Different amounts and other differences: same rows, counts and sums as over whole rows, amounts largest first, for every slice size and for a big Excel report's pieces | `slices.test.ts` |

## Open questions
- Whether to offer "download only this group" as the default for big results.
- Whether 50,000,000 (D5) is the right limit.
