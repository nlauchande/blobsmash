# Spec: 0015-live-bug-fixes

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0015-live-bug-fixes`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Causes
1. Every file was given to DuckDB under the same name (`data-source.parquet`; `a-…` and `b-…` in
   Match). DuckDB caches what it reads from a file by name, so the next file was read partly from the
   previous file's bytes.
2. The name of the output file was made from the table's name. For "differ" the "table" is a whole
   query with quotes in it, which broke the `COPY … TO '…'` statement.

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | How to stop DuckDB reusing old bytes | A new name for every file opened | Keeps the cache, which saves reading a Parquet file from disk again for each filter. Turning the cache off (`enable_external_file_cache = false`) is the alternative; its cost was not measured |
| D2 | CSV output name | Fixed per side (`a-out.csv`) | It never depends on what is being downloaded |

## Behaviour
1. Opening another file, replacing A or B, or swapping them always reads the newly named file: count,
   preview, filters, matches and downloads.
2. Reconcile, "differ", "Download CSV" gives one row per failed check, as on the page.

## Edge cases
- The new file is smaller or larger than the one before, or the first file is opened again.
- Replacing one side of Match leaves the other side as it was.
- Column headings with an apostrophe (from a file name) in the "differ" download.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0015-live-bug-fixes/`. They run the site's own `Engine`
on a real DuckDB in Node.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given a file is open, when a smaller, a larger, then the first file again is opened, then count, preview and CSV hold only the new file's rows (Parquet and CSV) | `engine.test.ts` 1 |
| 2 | Given A and B are open, when A is replaced or the files are swapped, then each side holds its own new file | `engine.test.ts` 2 |
| 3 | Given a query with quotes in it, when it is downloaded as CSV, then the file has its rows | `engine.test.ts` 3 |
| 4 | Given a plain table and a filter, when it is downloaded twice, then each file has its own rows | `engine.test.ts` 4 |

`changes/0015-live-bug-fixes/check.cjs` checks the same things in a browser on the built site, reading the
downloaded files back.

## Open questions
- **A third bug, not fixed here:** in Filter rows, the third JSON file opened in one tab fails with
  "Out of Memory Error: Allocation failure", even with small files. It happened in 3 of 3 runs on
  main's build and 3 of 3 with this change. The cause was not looked into. Should it become its own
  change?
