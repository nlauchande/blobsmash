# Spec: 0010-db-benchmark

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0010-db-benchmark`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

The reference is github.com/duckdblabs/db-benchmark at the commit named in `bench/reference.json`.

## Decisions
D1 to D10 were fixed and committed before the published runs were made, except the last sentence of D6. That and D11 came while they
were being made, and neither looks at a timing.

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | What "Blobsmash" means here | The real `Engine` class (`src/filter/engine.ts`) in Chromium, on a page built only for the benchmark. Files are opened with `Engine.open()`, then the reference's SQL runs through `Engine.rows()` | It is the engine people get, with its settings: DuckDB-WASM, one thread, no disk to spill to |
| D2 | Questions and code | Extracted by script from the reference into `reference.json`. pandas and Polars run the reference's own lines | Nobody can say we wrote slow code for the others |
| D3 | Data | The reference's R generator ported with R's own random numbers, seed 108. Groupby at 1e6 and 1e7 rows, K = 1e2, no missing values, unsorted, and the matching joins | The 1e7 data can then be checked against the reference's published answers |
| D4 | Joins at 1e6 | The small table keeps 10 rows. The reference refuses this size, as n / 1e6 would leave 1 row | Marked as our extension wherever shown |
| D5 | Engines | Blobsmash, pandas, Polars with default threads and with 1; native DuckDB of the same version, default threads and 1 | Blobsmash has one thread, so both comparisons are needed. DuckDB with 1 thread shows what the browser costs |
| D6 | Repeats | 3 full runs, each a new process that asks every question twice, in order. The engine, task and size with the fewest kept runs goes next | The reference asks twice; the spread needs more. A complete first pass exists early |
| D7 | Which number is quoted | The median over the 3 runs, with the lowest and highest beside it. First and second time are always both shown. Ratios between engines are given for both | One rule, chosen in advance |
| D8 | Noise | A run starts only when other programs use under 3% of the CPU. It is discarded if they used over 5% during it, or the host took over 2%. Discarded runs stay in the raw file, marked, and are made again | The rule never looks at a timing |
| D9 | Failures | A question that fails is reported as failed with its message, and leaves every average. It is asked once more, alone in a new browser, untimed. The next one starts in a new browser | A gap must not look like a result |
| D10 | Right answers first | A timing counts only if its row count is equal and its checksums agree within 1e-6 (relative) in every engine, and at 1e7 with the reference's published ones | Polars holds the join values as 32-bit floats, as the reference loads them, so exact equality is not possible |
| D11 | Known overlaps | Another job ran browsers without waiting its turn, twice. Every run overlapping those times (30 seconds wider on both sides) is excluded by the clock, listed on the page, kept in the raw file, and made again | The noise rule might miss a mild disturbance |

## Behaviour
1. `node bench/generate.ts groupby|join <rows> <folder>` writes the CSV files.
2. `node bench/run.ts --data <folder> --python <python>` makes the runs, one new process each,
   and adds each to `bench/results/runs.jsonl`. `--verify` checks answers more deeply, untimed:
   each value column weighted by each key.
3. `node bench/report.ts` writes `bench/RESULTS.md` and its charts from the raw files. It refuses
   if any answer disagrees.
4. The page says first what was measured: SQL on Blobsmash's engine, not something a visitor can
   click today.
5. It gives, per size and task: a table of first and second times with their spread, the ratio to
   Blobsmash, load times apart from question times, failures, and every difference from the reference.

## Edge cases
- Blobsmash's tab runs out of memory or crashes: recorded as failed (D9).
- A run lasts over 8 minutes: stopped, recorded as timed out (the reference allows 10 at 1e7).
- The machine never becomes idle: the run is not made and nothing is recorded.
- An engine that finished only some questions is compared only on those, and the page says so.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0010-db-benchmark/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given seed 108, the generator gives R's own random numbers, and the first rows of the reference data | `generator.test.ts` "draws the same numbers as R", "makes the same data twice" |
| 2 | Tables have the reference's columns, ranges and key overlap (90% shared, 10% on each side) | `generator.test.ts` "groupby columns…", "join keys…" |
| 3 | The ten groupby and five join questions are there, in the reference's order, and the scripts run that code | `queries.test.ts` |
| 4 | On a small table in DuckDB-WASM, every question gives the same answer as plain JavaScript, or the right row count and checksum | `queries.test.ts` "gives the right answer…" |
| 5 | Rebuilding the report from the raw files gives exactly the committed page and charts | `report.test.ts` "is built from the raw runs" |
| 6 | A changed timing changes the page; a wrong answer or a discarded run doesn't get in | `report.test.ts` |
| 7 | Every run that overlaps a known busy time is excluded, no other is, and the page lists them | `report.test.ts` "excludes every run…" |
| 8 | The site's build and dependencies don't know about `bench/` | `site.test.ts` |

## Open questions
See the pull request, "Open questions for the owner".
