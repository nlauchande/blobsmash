# Spec: 0008-match-large-files

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0008-match-large-files`) -> done -->

## Decisions

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Spaces inside keys | Key cleaning (on by default) drops every space, not only those at the ends: "600101 0000 037" = "6001010000037", "AB 12" = "ab12". Turning cleaning off still compares keys exactly | IDs, account and phone numbers are often written with spaces; for a key, a space never tells two records apart |
| D2 | Trying key pairs on the data | Only while both files together have at most 2,000,000 rows. Above that, the best pair by column names is used and the person can change it | Each try is a full pass over both files: seconds on small files, minutes on 10M rows |
| D3 | Counting | One query per key choice cleans each file's keys once and gives matched rows, all rows and duplicate keys for both sides; the result is remembered until a file changes | Was three queries that cleaned every key six times |

## Behaviour
1. When both files are open, the status line says "Looking for the column to match on…" while
   key pairs are tried (small files only, D2), then the setup appears.
2. While a key's counts are being worked out for more than a moment, the count box says
   "Counting matches across N rows…" (muted, gently pulsing; still with reduced motion).
3. Counts and duplicate warnings are as in 0007, from `keySummarySql` (D3). Switching goals
   reuses them.
4. Key cleaning drops all spaces (D1); its checkbox reads "Ignore case, spaces and leading zeros". Reconcile's text checks are unchanged (trimmed, any case).
5. A match that fails with DuckDB's "Out of Memory" error shows: "These files are too big to
   match in this tab: the browser gives it about 3 GB of memory. Try smaller files, or fewer
   columns." Other errors are shown as before.

## Edge cases
- A file is opened again or A and B are swapped: remembered counts are dropped.
- The person changes the key while counts are still running: only the latest key's counts show.
- A key column that is all blanks: no matches, no duplicates.

## Acceptance tests
| # | Given / when / then | Test |
|---|---|---|
| 1 | Given two small tables, `keySummarySql` gives the same numbers as `matchCountSql` and `duplicateKeysSql` (cleaned and not), also for a two-column key | `summary.test.ts` "gives the same counts…", "works on a two-column key" |
| 2 | "600101 0000 037" and "6001010000037" clean to the same key; uncleaned they differ | `summary.test.ts` "key cleaning ignores spaces inside a key…" |
| 3 | Two 10M-row Parquet files in Chrome: setup shows within a second of the second file opening; counts show 3,000,000 in both on `id_number` ↔ `national_id` | Playwright evidence in the PR (too slow for the test suite) |

## Open questions
- The leaner result engine for 10M × 10M matches (row-number pairs, joined back to the files only
  for the preview and downloads, written in chunks) is a separate change; a test in Node showed
  the pairs for Natu's files take 14 s and fit in memory, where the whole-row result does not.
