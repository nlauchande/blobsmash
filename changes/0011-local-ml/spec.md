# Spec: 0011-local-ml

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0011-local-ml`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

Routine: no data leaves the browser, the CSP and dependencies don't change, and no auth, payments
or gate tooling are touched. The page works on whatever the visitor opens, which can be personal
data; it is only held in their tab.

## Decisions (recommended, for the owner to confirm when approving)
| # | Question | Recommendation | Why |
|---|---|---|---|
| D1 | Engine | **Our own boosted trees plus straight-line models, in TypeScript, no new dependency** | Same quality as scikit-learn on ten public datasets, at a thousandth of Pyodide's download. See "Engine" |
| D2 | Which model makes the predictions | **The one that was tested** | What was measured is what is used. Refitting on all rows might be a little better, but then no score describes it |
| D3 | Test rows | **A fifth, same mix of answers, seeded** | Repeatable, and what people expect |
| D4 | Large files | **At most 200,000 rows and 8M cells, picked at random, said on the page** | Keeps training to about a minute at worst. See "Timings" |
| D5 | Page name and address | **"Predict a column.", `learn.html`** | Says what it does without "machine learning" |
| D6 | Home page | **Not linked yet** | 0006 and 0007's approved tests fix the list at three rows. See open question 1 |

## Engine
@@ENGINE@@

## Behaviour

### Opening a file
1. `learn.html` takes one CSV, TSV, TXT, Excel, Parquet, JSON or JSONL file, by picker or drop, with
   a sheet picker for workbooks. It is read by the Filter rows engine, unchanged.
2. Every column is measured on up to 100,000 random rows: blanks, different values, text length,
   whole numbers, leading zeros.

### What to predict
3. Someone picks the column. Nothing is preselected. Dates, lists, empty and constant columns can't
   be picked and say why.
4. blobsmash suggests **a category** (text, yes/no, two values, or whole numbers with at most 10
   values) or **a number** (the rest), with the reason. The other choice stays open unless
   impossible: text can't be a number, and more than 50 values can't be categories.
5. Notes appear before training: fewer than 30 answered rows stops it; under 300 warns; an answer
   covering 90% of rows, more than 15 answers, and answers in fewer than 10 rows are pointed out;
   rows without an answer are counted and left out.

### What to learn from
6. Other columns are ticked, except those suggested to leave out, listed with the reason: IDs (by
   name and uniqueness), serial numbers, free text, text that differs in almost every row, one
   constant value, almost always blank, lists or objects. Any but the last can be ticked back.
7. Text that is at least 95% numbers (a stray blank or "n/a") is read as numbers, unless it has
   leading zeros. Dates become date, month, weekday and day (and hour when times are present).

### Training
8. DuckDB picks the rows and the worker trains, with a progress bar and **Cancel**. Nothing heavy
   runs on the page's own thread.
9. A fifth of the rows is held back. On the rest, trees and straight-line models are compared (five
   folds up to 10,000 rows, one check fold above). Cut points, category lists, blanks and the number
   of trees are fitted inside each fold. The best is trained on all the training rows (on a very
   large table it is kept as compared, to halve the wait) and scored once on the held-back rows.
10. Random choices use a fixed seed: same file and settings, same result.

### Result
11. Headline: "Right 81% of the time on 1,127 rows it had never seen. Always guessing “false” would
    be right 73% of the time", or "Off by 283 on average…" against always guessing the middle value.
12. Categories: accuracy, its 95% range, F1 averaged over the answers, a confusion matrix (the
    rarest answers added together past eight) and per answer how often it is right and how many it
    finds. Numbers: average miss (MAE), its range, R², and real against guessed as dots.
13. Columns that matter most: how much worse the guesses on the held-back rows get when that column
    is scrambled. The text says this is what the model uses, not what causes what.
14. Warnings: a column that alone removes 85% of the simple guess's errors (97% for numbers) comes
    with a button to leave it out and train again; nearly perfect results; no better than the simple
    guess; test rows that are exact copies of training rows; dates (the test isn't a forecast).

### A second file
15. Columns are found by name, ignoring case, spaces, `_`, `-` and `.`. A missing column, or one that
    held numbers and now mostly doesn't, stops with a message naming it.
16. Odd cells become blanks and are counted. Values never seen in training are treated as blanks,
    and mentioned from 5% of rows.
17. The file comes back in its own order with `predicted <column>` added, and for categories
    `predicted <column>: how sure` (0 to 1). A clashing name gets "(2)". Preview, CSV and Excel.
18. The copy says the answers are guesses, about as good as the test.

## Edge cases
- DuckDB reads a CSV column holding only `F`, or only yes and no, as true and false. Such values are
  matched to the one known value that means the same.
- A blank answer row is never trained or tested on. An answer with one row goes to training.
- Changing any choice drops the model, so a result never sits next to settings that didn't make it.
- Out of memory gives a plain message. Files over 200,000 rows are filled in slices.

## Timings
@@TIMINGS@@

## Acceptance tests
Each one maps to a test in `tests/acceptance/0011-local-ml/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | The split is seeded, keeps the mix of answers, never shares a row | `model.test.ts` › split |
| 2 | Categories (two and several answers) and numbers beat the simple guess by a clear margin | `model.test.ts` › training |
| 3 | The same input gives the same result | `model.test.ts` › same result |
| 4 | Random answers are not reported as learnable; too few rows, one answer or too many answers say so | `model.test.ts` › training |
| 5 | Encoders only know the rows they were fitted on | `model.test.ts` › no leakage |
| 6 | A giveaway column and copied rows are flagged | `model.test.ts` › no leakage |
| 7 | Blanks, unseen values and dates work when predicting | `model.test.ts` › predicting |
| 8 | Accuracy, F1, ranges, R² and MAE match their definitions, with the baseline | `model.test.ts` › scores |
| 9 | Category or number is suggested with a reason | `advise.test.ts` › suggestions |
| 10 | IDs, free text, constants and lists are left out with a reason; useful columns stay | `advise.test.ts` › suggestions |
| 11 | Every warning in items 5 and 14, and the headline with its simple guess | `advise.test.ts` › warnings |
| 12 | A second file: names forgiven, missing and mistyped columns named | `advise.test.ts` › a second file |
| 13 | Column measurements, in a real DuckDB | `sql.test.ts` › measures |
| 14 | A repeatable random sample of answered rows only, capped by rows and cells | `sql.test.ts` › sample |
| 15 | Odd values: thousands commas, times, 1.0 as 1, text among numbers | `sql.test.ts` › odd values |
| 16 | Guesses land on the right rows; labels stay text; hostile names stay data | `sql.test.ts` › guesses |
| 17 | The page is built, precached, links home, adds no dependency, and trains in a worker | `pages.test.ts` |

The flows, timings, offline use and looks are checked in Chromium on the built site; commands and
output go in the PR.

## Open questions
1. **Home page row.** Approved tests of 0006 and 0007 require exactly three rows, so the page is only
   reachable at `./learn.html`. Recommend approving an edit to both tests; the row is in the PR.
2. **Runner-up engine.** scikit-learn through Pyodide works and scores the same. Recommend keeping it
   in reserve for things our engine will never have (clustering, more model types), not for this.
3. **Refit on all rows** before filling in the second file (D2)? Recommend no.
4. **Saving a model** for next month (issue 14, item 6). Recommend its own change: the model is plain
   data, so it can be a small file.
5. **Yes/no columns come back as true/false**, because the shared engine reads CSVs that way (also in
   Filter rows and Match). Recommend fixing it in the engine, in its own change.
6. **One-sided answers.** The page warns but doesn't let someone say "missing a yes is worse than a
   false alarm". Recommend a later change if people ask.
