# Spec: 0011-local-ml

Status: approved
*Approved by Natu on 2027-01-01, in the project thread.*
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0011-local-ml`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

Routine: no data leaves the browser, the CSP and dependencies don't change, and no auth, payments
or gate tooling are touched. The page works on whatever the visitor opens, which can be personal
data; it is only held in their tab.

## Decisions
| # | Question | Recommendation | Why |
|---|---|---|---|
| D1 | Engine | **Our own boosted trees plus straight-line models, in TypeScript, no new dependency** | Same quality as scikit-learn on ten public datasets, at a thousandth of Pyodide's download. See "Engine" |
| D2 | Which model makes the predictions | **The one that was tested** | What was measured is what is used. Refitting on all rows might be a little better, but then no score describes it |
| D3 | Test rows | **A fifth, same mix of answers, seeded** | Repeatable, and what people expect |
| D4 | Large files | **At most 200,000 rows and 8M cells, picked at random, said on the page** | Keeps most trainings in seconds; the worst measured took 71 s. See "Timings" |
| D5 | Page name and address | **"Predict a column.", `learn.html`** | Says what it does without "machine learning" |
| D6 | Home page | **Third row, after Match, marked "Optional"** | Approved with this spec, along with the edits under "Earlier acceptance tests" |
| D7 | Who downloads it | **Only people who open it.** Its files are left out of the offline copy made on the first visit, and kept from the first time the page is opened | Natu, 2027-01-01: "The ML component should be optional and dependant on the user." An exception to the precache rule in AGENTS.md, as for the DuckDB engine |

## Engine
Measured on ten public datasets (nine from OpenML, one from scikit-learn) with **one shared split**: the one
the page itself makes. Every engine's guesses for the held-back rows were scored by scikit-learn's
own metrics, which also confirm the page's own accuracy, F1, R² and MAE to nine digits.

| | Ours (chosen) | scikit-learn in Pyodide (runner-up) | ml.js random forest |
|---|---|---|---|
| Extra download, compressed | **25 KB** (page, styles and worker) | **28.1 MB**, before any of our own code | not built |
| Files to host and cache offline | none beyond the build | 10, with a new service worker rule | none |
| New dependency | none | Pyodide, NumPy, SciPy, scikit-learn, joblib, threadpoolctl | `ml-random-forest` |
| Quality | level with scikit-learn | the reference itself | level or worse, on small data only |
| Speed | 0.6 to 12 s | 0.3 to 1.8 s per model, after starting up | 12 to 40 s on 1,000 to 1,600 rows |
| Cost to us | about 1,600 lines of model code to own | large upgrades, a second runtime in memory next to DuckDB | too slow |

TensorFlow.js was not measured: it has no boosted trees to speak of and suits other problems. Two
small XGBoost ports on npm exist; they were not installed or measured, being little-known binaries.

**Quality.** HGB is `HistGradientBoosting` with its defaults; ours chooses between two and five
candidates, so this is not one model against one model. "–" means not run.

| Dataset | Rows | Metric | Baseline | **blobsmash** | sklearn HGB | sklearn forest | sklearn linear | Pyodide HGB | ml.js forest |
|---|---|---|---|---|---|---|---|---|---|
| titanic | 1309 | Accuracy | 0.618 | 0.824 | 0.828 | 0.824 | 0.824 | 0.836 | 0.832 |
|  |  | Macro F1 | 0.382 | 0.806 | 0.813 | 0.812 | 0.808 | 0.823 | 0.805 |
| credit-g | 1000 | Accuracy | 0.700 | 0.765 | 0.750 | 0.740 | 0.735 | 0.715 | 0.700 |
|  |  | Macro F1 | 0.412 | 0.704 | 0.690 | 0.644 | 0.666 | 0.641 | 0.412 |
| wine-quality-red | 1599 | Accuracy | 0.425 | 0.659 | 0.697 | 0.684 | 0.588 | 0.691 | 0.634 |
|  |  | Macro F1 | 0.099 | 0.320 | 0.344 | 0.335 | 0.268 | 0.342 | 0.288 |
| telco-churn | 7043 | Accuracy | 0.735 | 0.808 | 0.801 | 0.784 | 0.809 | 0.795 | – |
|  |  | Macro F1 | 0.423 | 0.732 | 0.725 | 0.698 | 0.743 | 0.714 | – |
| bank-marketing | 45211 | Accuracy | 0.883 | 0.909 | 0.908 | 0.905 | 0.900 | 0.908 | – |
|  |  | Macro F1 | 0.469 | 0.757 | 0.756 | 0.721 | 0.695 | 0.753 | – |
| adult | 48842 | Accuracy | 0.761 | 0.878 | 0.876 | 0.862 | 0.858 | 0.876 | – |
|  |  | Macro F1 | 0.432 | 0.823 | 0.819 | 0.800 | 0.791 | 0.819 | – |
| house-prices | 1460 | R² | -0.052 | 0.917 | 0.910 | 0.892 | 0.857 | 0.912 | – |
|  |  | MAE | 56,057 | 14,469 | 14,944 | 17,366 | 19,159 | 14,948 | – |
| bike-sharing | 17379 | R² | -0.068 | 0.958 | 0.953 | 0.951 | 0.403 | 0.953 | – |
|  |  | MAE | 137 | 24 | 26 | 25 | 104 | 26 | – |
| california-housing | 20640 | R² | -0.055 | 0.845 | 0.828 | 0.798 | 0.614 | 0.828 | – |
|  |  | MAE | 0.883 | 0.292 | 0.316 | 0.334 | 0.526 | 0.316 | – |
| diamonds | 53940 | R² | -0.146 | 0.981 | 0.981 | 0.980 | 0.923 | 0.980 | – |
|  |  | MAE | 2,794 | 277 | 282 | 272 | 736 | 286 | – |

One split proves little on small data, so the five smaller datasets were repeated over ten splits. On
two of them scikit-learn is slightly ahead on average; every difference is within about one standard deviation:

| Dataset | Metric | Splits | blobsmash mean | sklearn HGB mean | Mean difference (± sd) | blobsmash ahead or level |
|---|---|---|---|---|---|---|
| titanic | Accuracy | 10 | 0.800 | 0.794 | +0.006 ± 0.021 | 7 of 10 |
| credit-g | Accuracy | 10 | 0.745 | 0.752 | -0.007 ± 0.019 | 3 of 10 |
| wine-quality-red | Accuracy | 10 | 0.671 | 0.682 | -0.011 ± 0.022 | 4 of 10 |
| telco-churn | Accuracy | 10 | 0.803 | 0.798 | +0.005 ± 0.007 | 8 of 10 |
| house-prices | R² | 10 | 0.884 | 0.873 | +0.011 ± 0.010 | 7 of 10 |

A wide table with seven answers (covertype, a 62,337-row sample) shows the cost of our choice: 92 s
against 1.4 s for one scikit-learn HGB on one thread, on a shared machine. Accuracy was 0.875 against
0.775, but that is HGB with its defaults and its own early stopping, not a tuned one.

**Time**, one thread each. ml.js was timed in an earlier run that shared the machine; the rest had it to themselves:

| Seconds | Rows | blobsmash (compares 2 to 5 models, then trains) | sklearn HGB | sklearn forest | sklearn linear | Pyodide HGB | ml.js forest |
|---|---|---|---|---|---|---|---|
| titanic | 1309 | 0.6 | 0.2 | 0.4 | 0.0 | 0.3 | 12.2 |
| credit-g | 1000 | 0.8 | 0.2 | 0.2 | 0.0 | 0.3 | 14.1 |
| wine-quality-red | 1599 | 2.5 | 0.7 | 0.3 | 0.0 | 1.4 | 40.0 |
| telco-churn | 7043 | 3.3 | 0.3 | 0.5 | 0.1 | 0.7 | stopped at 240 |
| bank-marketing | 45211 | 2.9 | 0.6 | 3.5 | 0.3 | 1.6 | – |
| adult | 48842 | 5.8 | 0.5 | 32.5 | 0.4 | 1.8 | – |
| house-prices | 1460 | 12.0 | 0.3 | 7.5 | 0.1 | 1.2 | stopped at 90 |
| bike-sharing | 17379 | 3.9 | 0.3 | 5.0 | 0.6 | 0.7 | – |
| california-housing | 20640 | 3.3 | 0.3 | 9.6 | 0.0 | 0.7 | – |
| diamonds | 53940 | 3.3 | 0.6 | 19.0 | 0.2 | 1.3 | – |

Machine: 4 cores of an Intel Xeon at 2.30 GHz, 15 GB. Node 22.24.0, scikit-learn 1.10.0 (native) and
1.8.0 (Pyodide 314.0.8). Ours, Pyodide and ml.js ran in Node, not in a browser; browser timings of
the finished page are under "Timings". Pyodide took 18.5 s to download and start on this connection.
The scripts are in `evidence/`.

**Why ours.** Pyodide trains faster and brings all of scikit-learn, but it would add 28 MB to a site
whose largest optional download is DuckDB's 8 MB, for results no better than these. The cost of our
choice is owning the model code, which is why it is checked against scikit-learn and not only against
itself.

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
On the built site in Chromium 159, alone on the machine above. "Stall" is the longest the page's own
thread was held up while training.

| File | Rows used | Read | Train and test | Longest stall |
|---|---|---|---|---|
| diamonds, 43,152 rows × 10, numbers | all | 2.1 s, including starting DuckDB | 3.9 s | 7 ms |
| orders (made up), 300,000 × 13, two answers | 200,000 | 3.0 s | 7.4 s | 1 ms |
| covertype, 581,012 × 55, seven answers | 62,337 | 4.9 s | **70.8 s** | 2 ms |
| orders (made up), 2,000,000 × 13, two answers | 200,000 | 4.6 s | 12.4 s | 10 ms |

Filling in a second file of 1,000,000 rows (after training on the 2,000,000) took 6.1 s, and its CSV
download 10.1 s.

Several answers on a wide table is the worst case, as every round grows one tree per answer. The
limits above were set after a first version took 146 s on the same rows (in Node, on a shared machine).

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
| 17 | The page is built, kept for offline use once opened, links home, adds no dependency, and trains in a worker | `pages.test.ts` |

The flows, timings, offline use and looks are checked in Chromium on the built site; commands and
output go in the PR.

## Earlier acceptance tests
Approving this spec also approved editing these tests, and nothing else in them:

| Test | Edit |
|---|---|
| 0006 › `home.test.ts` › task list | Four rows instead of three, with Predict a column third |
| 0007 › `pages.test.ts` › page | The home list's links include `./learn.html` |
| 0011 › `pages.test.ts` › page | `learn.html` is in the optional list, not the first-visit list (D7) |

## Open questions
1. **Home page row.** Settled on 2027-01-01: added, see D6.
2. **Runner-up engine.** scikit-learn through Pyodide works and scores the same. Recommend keeping it
   in reserve for things our engine will never have (clustering, more model types), not for this.
3. **Refit on all rows** before filling in the second file (D2)? Recommend no.
4. **Saving a model** for next month (issue 14, item 6). Recommend its own change: the model is plain
   data, so it can be a small file.
5. **Yes/no columns come back as true/false**, because the shared engine reads CSVs that way (also in
   Filter rows and Match). Recommend fixing it in the engine, in its own change.
6. **One-sided answers.** The page warns but doesn't let someone say "missing a yes is worse than a
   false alarm". Recommend a later change if people ask.
