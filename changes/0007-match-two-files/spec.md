# Spec: 0007-match-two-files

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0007-match-two-files`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

Routine: no data leaves the browser, the CSP and dependencies don't change, and no auth,
payments or gate tooling are touched. Wireframes: project files `match-two-files/wireframes/`.

## Decisions (recommended, for Natu to confirm when approving)
| # | Question | Recommendation | Why |
|---|---|---|---|
| D1 | Add details: a key appears more than once in B | **Use the first match** (B's file order), with a warning naming how many keys and rows; a picker offers "repeat the row for each match" | Same as VLOOKUP, so totals don't silently grow |
| D2 | Key cleaning | **On by default**: trim, ignore case, and strip leading zeros from keys made only of digits ("00123" = "123" = 123). A checkbox turns it off | The most common reason VLOOKUP "misses" |
| D3 | Reconcile: a key appears more than once on either side | **Its own group, "Duplicate keys"**, left out of agree/differ, and listed in the report | Pairing duplicates guesses; many-to-one is a later change |
| D4 | Reconcile tolerances | Numbers: an absolute amount (default 0.01). Dates: days (default 0). Text: exact after cleaning (D2) | Covers bank vs ledger without settings nobody understands |
| D5 | Column names that exist in both files | B's copy gets B's file name in brackets: `city (customers)` | Readable in Excel; no silent overwrite |
| D6 | Where Match sits on the home list | **Second row**, between Find rows and Combine | Data tasks together; Combine (which also does PDFs) last |

## Behaviour

### Page and home row
1. `match.html` is a Vite input and is precached. It starts with `a.back[href="./"]`, the
   heading **Match two files.**, and the line "Look things up, compare two lists, or reconcile
   two files. It all happens in this tab — **nothing is uploaded**."
2. The home list gets a row, second: **Match two files**, line "Look things up, compare two
   lists, or reconcile them", link `./match.html`, with a two-circles icon.

### Adding files
3. Two slots: **A** ("your main file") and **B** ("the file to compare with"). Each accepts
   one file of the Filter rows formats (CSV, TSV, TXT, Excel, Parquet, JSON, JSONL), via picker
   or drop. Dropping two files at once puts the bigger file (in bytes) in A and the other in B,
   with a "Swap" link. A third file is turned away with a message.
4. Each slot then shows name, size, rows and columns, a sheet picker for workbooks with more
   than one sheet, and "Change". Both files are loaded into one DuckDB instance as tables `a` and
   `b`, using the Filter rows engine (lazy, in a worker, offline add-ons).

### Goal and keys
5. Three goals as radio cards: **Add details**, **Compare two lists**, **Reconcile**. Add
   details is chosen by default.
6. **Match rows on**: one or more pairs (column in A, column in B). blobsmash pre-fills the
   best pair from `suggestKeys` (row 7 of the tests): same name ignoring case, spaces and `_`;
   then `x_id`/`xid`/`x id` in A with `id` in B (and the reverse); then email-like names; then
   the first pair of same-typed columns. If nothing scores, the pickers start empty.
7. Under the keys: "**N of M** rows in A find a match in B" (and the same for B in Compare and
   Reconcile), updated as keys change. When a key repeats, a warning names how many key values
   repeat and how many rows that affects (D1, D3).
8. "Ignore case, extra spaces and leading zeros" checkbox, on by default (D2).

### Goal settings
9. **Add details**: chips for B's columns to bring over, all but the key columns ticked; the D1
   picker when B has repeated keys.
10. **Compare two lists**: no settings.
11. **Reconcile**: "Check that these agree": rows of (column in A, column in B, allowed
    difference). The first number pair and the first date pair found are pre-filled. Allowed
    difference is a number for numbers, days for dates, and "exact" for text (D4). Optional:
    the amount column whose totals are compared (defaults to the first number check).

### Result
12. A **Match** button runs it. The result shows counts, then the first 100 rows.
    - Add details: rows kept (= rows of A, or more with "repeat"), matched, not found. Brought-over
      columns are tinted; cells with no match are empty and marked.
    - Compare: in both, only in A, only in B. One table with a `found_in` column (`both`,
      `only A`, `only B`), A's columns then B's (D5 for clashes).
    - Reconcile: total in A, total in B, gap; groups agree, differ, only in A, only in B,
      duplicate keys, each with its count and amount. A line shows the groups add up to the gap.
      Clicking a group shows its rows; for "differ", one row per failed check: key, column,
      A value, B value, B − A.
13. Downloads: CSV or Excel of the shown result (all rows). Reconcile: one Excel report with
    sheets Summary, Agree, Differ, Only in A, Only in B, Duplicate keys.
14. Changing a file, a key or a setting clears the result until Match is pressed again.

### SQL (`src/match/sql.ts`)
15. All SQL is built by pure functions over tables `a` and `b`, with identifiers quoted and
    values escaped by the Filter rows helpers:
    - `keyExpr(table, column, clean)`: the key expression (D2 when `clean`).
    - `matchCountSql(keys, clean)`: rows of A with a match, rows of B with a match.
    - `duplicateKeysSql(side, keys, clean)`: repeated key values and the rows they cover.
    - `lookupSql({ keys, bring, clean, repeat, bName })`
    - `compareSql({ keys, clean, bName })`
    - `reconcileSql({ keys, checks, clean })` → each row with `status` in `agree`, `differ`,
      `only_a`, `only_b`, `duplicate`.
    - `suggestKeys(columnsA, columnsB)` (not SQL): ranked key pairs.

## Edge cases
- A key column is empty in a row: that row never matches (it is "not found" / "only in").
- Keys of different types (number in A, text in B): compared as cleaned text.
- Same file in A and B: works (everything matches).
- A file fails to open: the slot shows the Filter rows error; the other slot is kept.
- Very wide B: the bring-over chips wrap; "Select all / none" links.
- Reconcile with no number check: totals and gap are hidden; groups still show.
- Phone: the result table scrolls sideways; counts and groups stack.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0007-match-two-files/`. The SQL tests run the
generated SQL in DuckDB-WASM's Node build (`@duckdb/duckdb-wasm`'s `duckdb-node-blocking`,
already installed) on small tables, so they check results, not SQL text.

| # | Given / when / then | Test |
|---|---|---|
| 1 | `keyExpr` with clean: " 00123 ", "123" and 123 give the same key; "ABC " = "abc"; "0" stays "0"; without clean, "00123" ≠ "123" | `sql.test.ts` › key cleaning |
| 2 | `lookupSql`: every A row kept in order, B's chosen columns added, no-match rows have nulls; a repeated B key uses B's first row, or repeats the A row with `repeat` | `sql.test.ts` › add details |
| 3 | `lookupSql` with a column named in both files: B's becomes `city (customers)` | `sql.test.ts` › name clash |
| 4 | `compareSql`: `found_in` is `both`, `only A`, `only B` with the right counts, on a two-column key | `sql.test.ts` › compare lists |
| 5 | `reconcileSql`: amounts within tolerance agree, outside differ; dates within N days agree; text after cleaning; unmatched rows are `only_a`/`only_b`; a key repeated on either side is `duplicate` | `sql.test.ts` › reconcile |
| 6 | `matchCountSql` and `duplicateKeysSql` return the counts shown under the keys | `sql.test.ts` › counts |
| 7 | `suggestKeys`: `customer_id`↔`id`, `Email`↔`email_address`, `Invoice No`↔`invoice_no` ranked first; unrelated columns give none | `suggest.test.ts` › suggestions |
| 8 | Hostile names and values (quotes, `; DROP TABLE`) stay data | `sql.test.ts` › escaping |
| 9 | `match.html`: Vite input, precached, back link, loads `src/match/main.ts`, accepts the formats; the home list has the row second; `src/main.ts` and `src/home.ts` never import DuckDB | `pages.test.ts` › page |

The flows (two files in, suggestion, warnings, three goals, downloads, offline), the 1M × 100k
timing, and the look on a phone are checked in Chrome with Playwright; commands, output and
screenshots go in the PR.

## Earlier acceptance tests
Adding the home row changes one approved test. **Approving this spec also approves this edit,
and nothing else:**

| Test | Edit |
|---|---|
| 0006 › `home.test.ts` › task list | three rows instead of two, with Match second (name, line and link as in item 2) |

## Open questions
- Should "Filter these results" hand the result to Filter rows without a download? Needs the
  result kept in the browser between pages (OPFS); proposed as its own change.
- Near-name matching and many-to-one reconciliation: separate changes, in which order?
- Should a reconcile setup be savable (a "recipe") for next month? Ties into the monetization
  idea; not in this change.
