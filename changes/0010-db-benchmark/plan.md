# Plan: 0010-db-benchmark

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Extract the questions, code and published answers from the reference (`bench/extract-reference.py`).
2. Port the generator with R's random numbers, and check the 1e7 checksums against the published ones.
3. One script for pandas, Polars and native DuckDB; one page and driver for Blobsmash.
4. The runner: waiting for an idle machine, measuring noise, timeouts, raw results.
5. A pilot run to find bugs, thrown away. Commit the rules. Then the published runs.
6. Exclude and remake runs that overlapped another job on the machine (`bench/exclusions.ts`).
7. The report and charts, written by a script. Acceptance tests. README.

## Files touched
- New: `bench/` (all of it), `tests/acceptance/0010-db-benchmark/`, this folder.
- Shared files: none. `.gitignore` already covers `dist/`, where the benchmark page is built.

## Risks
- The browser runs out of memory at 1e7 rows. We'll know from the recorded failures; they are results.
- Other work on the machine slows a run. The runner measures it and discards by a fixed rule.
- A port that only looks like the reference data. The published checksums would not match.
