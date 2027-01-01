# Spec: 0022-odd-rows

Status: approved
Risk: routine

*Approved by Natu on 2027-01-01, in the project chat, with all the open proposals.*
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0022-odd-rows`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | How a row is judged | Each column is guessed from the others. A row is as odd as its worst miss | Finds far more than an isolation forest, the common method, and gives a reason. See "Trial" |
| D2 | What the page shows | The 100 oddest rows in order, and how many "stand out" | Every file has an oddest row, so the page says when none stands out |
| D3 | Words | "Odd" and "worth a look". Never "wrong", "fraud" or "anomaly" | The tool can't know why a row differs |
| D4 | Large files | Learns from a random part of the file, at most 50,000 rows and fewer for wide files. **Every row is scored** | Learning from all rows is slow: 200,000 rows of 5 columns took 23 s with half the rounds |
| D5 | Page and home | "Find odd rows.", `odd.html`, a home row after Predict a column | It is a job of its own |

## Trial
Three made-up payment files of 20,000 rows with about 100 planted mistakes each, run in Node with the
trees in `src/learn/`. Mistakes found among the 100 oddest rows of each file, added up:

| Method | Found | Amount 10 times too big or small | Wrong category | Per file |
|---|---|---|---|---|
| Isolation forest | 29 of 299 | 25 of 150 | 4 of 149 | 0.2 s |
| Each column from the others, one spread for all rows | 215 of 299 | 150 of 150 | 65 of 149 | 2.1 s |
| **The same, with the spread learned per row, 80 rounds** | **260 of 299** | 132 of 150 | 128 of 149 | 4.3 s |

The data and the mistakes were made up by the author of the method. Real files will be harder. Two clean
files of 10,000 rows still had 17 and 21 rows that "stand out".

## Behaviour
1. **Opening a file** works as in Predict a column: CSV, Excel, Parquet or JSON, by picker or drop.
2. **Columns** that only name a row (IDs, serial numbers), hold free text or are constant are left out,
   each with its reason, by the same rules as Predict a column. Any but lists can be put back.
3. **Checked columns:** numbers, and categories with at most 50 values. Dates and longer category lists
   are used as clues but not checked themselves.
4. **Checking** runs in a worker with a progress bar and Cancel. No row is judged by a model that learned
   from it: the file is split in two, and each half is judged by the other.
5. **Result:** "12 of 20,000 rows stand out", then a table of the 100 oddest with the odd cell marked and
   the reason in words: "“amount” is 4,200. Rows like this are usually around 420."
6. **Clicking a column name** in the reasons leaves that column out and checks again.
7. **Downloads**, as CSV or Excel: the odd rows only, or the whole file in its own order. Both add
   `odd: rank` and `odd: why`. A name already in the file gets "(2)".

## Edge cases
- Fewer than 100 rows, or fewer than two usable columns: a message, and nothing is checked.
- Nothing stands out: the page says so first, and still lists the oddest rows below.
- A blank cell is never the reason a row is odd. The row's other cells are still checked.
- A category seen only once or twice is often odd. The reason then gives the usual value, as for any other.
- A mistake made often enough looks normal and isn't found. The page says this.
- Amounts that are all above zero are compared by ratio, so 42 and 4,200 are as far from 420.
- The same file and columns always give the same order.
- Out of memory: the plain message from Predict a column.

## Acceptance tests
Rows 1 to 7 map to tests in `tests/acceptance/0022-odd-rows/`. Rows 8 to 12 need a browser, so
`changes/0022-odd-rows/check.cjs` will check them on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given 20,000 payments with 100 planted mistakes, then at least 75 are in the 100 oddest rows, over 65% of each kind, and the reason names the right column for over 90% of those | `find.test.ts` |
| 2 | Given a clean file of 10,000 rows, then at most 30 stand out | `find.test.ts` |
| 3 | Given the same file twice, then the order is the same and holds every row once | `find.test.ts` |
| 4 | Given blank cells, then they are never the reason | `find.test.ts` |
| 5 | Given too few rows or one column, then a message says so | `find.test.ts` |
| 6 | Given a number or a category, then the reason gives its value and the usual one | `find.test.ts` |
| 7 | The page is built, linked from home, works in a worker and adds no dependency | `pages.test.ts` |
| 8 | Given a file with IDs and free text, then they are left out with a reason and can be put back | `check.cjs` columns |
| 9 | Given both downloads, then rows and order are right, and the added names don't clash | `check.cjs` downloads |
| 10 | Given 1,000,000 rows, then every row is scored, and given 50 columns it finishes in about a minute. Times go in the PR | `check.cjs` large |
| 11 | Given the network is off after one use, then it still works, and no request ever left the site | `check.cjs` offline |
| 12 | Given light, dark and a 390 px phone, then nothing scrolls sideways | `check.cjs` looks |

The build must also be tried on at least three public datasets with mistakes planted in them, with the
results in the PR. If it finds fewer than half in the top rows there, it doesn't ship.

## Earlier acceptance tests
Approving this spec also approves editing these, only to add the new home row:
0006 › `home.test.ts` › task list, 0007 › `pages.test.ts` › page, and, if 0020 has merged, its count of
task pictures in `look.test.ts`.

## Open questions
- **Order.** Suggested: after 0020, which redraws the home page.
- **Repeated payments** (same supplier and amount, days apart) are a common ask and need no model.
  Recommend a separate change.
