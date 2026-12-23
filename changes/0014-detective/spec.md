# Spec: 0014-detective

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0014-detective`) -> done -->

## Decisions

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | How cells are read | CSV and Excel cells go to DuckDB as plain text, exactly as written, in a wrapping its CSV reader can't misread | DuckDB's reader guesses types: "00123" becomes 123 and mixed dates are lost before anyone can explain them |
| D2 | JSON and Parquet | Read by DuckDB directly (`Engine.open`), then turned into text | They carry their own types; there is nothing to guess |
| D3 | What a column holds | Judged on up to 1,500 different values (the 200 most common and a spread of the rest), then the name | Values can't lie the way names do; a sample keeps big files quick |
| D4 | What a step changes | Counted on every row, never on the sample | The count is a promise |
| D5 | On by default | Steps that lose nothing: spaces, sure blanks ("N/A", "-", "NULL"), mixed dates, written numbers, one spelling (case, dash, dot), repeated header rows, lines above the header | Asked for by the owner |
| D6 | Off by default | Steps that lose something or could be wrong: repeated rows, total rows, "none"/"unknown" in word columns, typing slips, country codes and names merged, a column with two currencies, dates that are all written one (non-ISO) way | Asked for by the owner |
| D7 | Day or month | Decided only when at least 10% of a separator's dates can be read one way only, and none the other. Otherwise the cells stay as they are and the person is asked | Never guess silently |
| D8 | Two-digit years | Only placed in a century when the column's four-digit years settle it | Same |
| D9 | Join keys | Compared as Match two files does (case, spaces and leading zeros ignored), on the cleaned files | Same meaning of "match" across tools |
| D10 | Which overlaps count | Share of values found on the other side, less what chance would give for two number ranges. 1..n against 1..n needs names that point at the same thing. Words (cities, statuses) need the same name, one row per value, and 80% overlap | Overlap alone is what fools people |
| D11 | Nothing is joined until accepted | No join is on by default | The person decides |
| D12 | The joined table | Starts from one file and keeps one row per row of it. A file with several rows per key is left out, and the page says so. An accepted many-to-many join repeats rows | Repeated rows quietly double totals |
| D13 | The report | One HTML file with no scripts | Opens anywhere, readable by anyone |
| D14 | Wording | Every sentence is a template filled with counts. No model | Asked for by the owner |
| D15 | Codes such as R101 | A letter stuck to digits (R101, MT5) is an amount only when the column's name is about money | Rooms and models look like rand and meticais |
| D16 | A workbook's sheet name | Counts as the file's name, unless it says nothing ("Sheet1") | "Returns" in `orders 2025.xlsx` isn't orders |
| D17 | DuckDB's file cache | Turned off on this page | Every file is opened under one name, and DuckDB 1.5 read a second Parquet file with the first one's bytes. The Filter page on main has the same fault; `engine.ts` is not this change's to edit |

## Behaviour
1. **Files in.** Drop, folder picker or file picker. Folders are walked all the way down. Files the
   computer keeps for itself (`.DS_Store`, `Thumbs.db`, `~$…`) are ignored. Files that aren't
   tables are listed under "Left alone" with what they are. Each sheet of a workbook is a table.
   More files can be added later; joins are looked for again.
2. **Reading.** Separator, header row and lines above it are worked out. Blank lines are left out
   and counted. Without a header, columns are "Column 1, 2…". Repeated names get a number.
3. **What it is.** A subject (one of 20) with reasons, "might be" when the lead is small, or "can't
   tell". Each column: ID or code, date, money, number, email, phone, country, category, name,
   yes/no, free text or empty, with the reason.
4. **Cleaning.** Order: repeated headers, totals, spaces, blanks, dates and numbers, spellings,
   repeated rows. Each step shows its reason, count and up to four examples, and has a switch.
   Switching one recounts the later ones and the joins.
5. **Questions** appear on the file, with three answers: two readings, or leave as is.
6. **Joins.** Key pair, rows that match, rows that don't with examples, rows never used, and one to
   one, one to many or many to many. Accept or Reject.
7. **Joined table** appears once a join is accepted. The starting file can be changed.
8. **Downloads.** Cleaned CSV per file, joined CSV, report, or all in one zip.

## Edge cases
- Damaged workbook, empty file, binary file called `.csv`, prose in a `.txt`: listed with a reason;
  the others carry on.
- Rows with more cells than the header, often from an unquoted comma: kept, with a warning that they
  sit one column too far right. Not repaired.
- A letter or note saved as `.txt` is left alone.
- Impossible dates (31/02/2025) and numbers that can't be placed are left as they are.
- `NA` in a country column is Namibia, not a blank.
- "None" in a column of words is only emptied if the person says so.
- Exact copies of a row don't stop a key from being "one per row".
- Over 400 MB of CSV or Excel: refused with a reason. Out of memory: said in plain words.
- Offline before the query engine was ever loaded: says it needs to be online once.

## Acceptance tests
| # | Given / when / then | Test |
|---|---|---|
| 1 | Cells with quotes, separators, line breaks, leading zeros: read back exactly | `read.test.ts` "keeps every cell…", "splits rows…" |
| 2 | Report title above the header, no header, repeated names, short and long rows | `read.test.ts` |
| 3 | Files that can't be read, or aren't tables: a plain reason each | `read.test.ts` "refuses…", "names files…" |
| 4 | Column meaning from values; a contradicting name doesn't win | `clean.test.ts` "what a column holds" |
| 5 | Trimming and blanks: on, counted, explained, with examples | `clean.test.ts` "trims and empties…" |
| 6 | All steps off gives the original cells | `clean.test.ts` "every step can be switched off…" |
| 7 | Mixed dates decided by evidence; asked when there is none or it conflicts | `clean.test.ts`, three date tests |
| 7b | Times with am and pm, midnight dropped | `clean.test.ts` "reads times…" |
| 8 | Numbers with currency, decimal comma, brackets; asked when unclear; two currencies left | `clean.test.ts`, two number tests |
| 9 | Spellings merged, slips only offered, look-alikes never merged | `clean.test.ts` |
| 10 | Repeated and total rows only suggested | `clean.test.ts` |
| 11 | Subject with reasons, or "can't tell" | `joins.test.ts` "subjects" |
| 12 | True joins found with right counts; 1..n, repeated words not suggested; many-to-many flagged | `joins.test.ts` "joins" |
| 13 | Joined table: accepted joins only, one row per starting row, right values | `joins.test.ts` |
| 14 | Report holds every step and escapes file contents | `joins.test.ts` |
| 15 | Page exists with its three ways in, no third-party assets | `joins.test.ts` "page" |
| 16 | Built site in Chromium: a messy folder end to end, downloads checked independently, originals unchanged, no request leaves the origin, works offline | `evidence/browser.cjs`, `evidence/drop_and_size.cjs`, output in the PR |
| 17 | Accuracy on development, held-out and three public folders | `eval/run.mjs`, `eval/real.mjs`, `results.md` |

## Open questions
1. **Home page.** Should the home list get a fourth row? It needs the owner to change approved tests
   of 0006 and 0007. Until then the page is reachable by address only.
2. **Dates written one way, but not year-month-day.** Left as they are (step offered, off). Should
   they be rewritten by default?
3. **Repeated rows.** Suggested, off. In most exports they are mistakes, but removing rows is a loss.
4. **Other languages.** Month names, "Total" and column words are mostly English. Portuguese first?
5. **Later links.** With 0011 a small model could name files the rules can't place; with 0012 the
   person could ask questions of the joined table. Both can take the cleaned tables as they are.
6. **Shifted rows.** Should the page offer to move them back? Northwind's customers file has 24.
