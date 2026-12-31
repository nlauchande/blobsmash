# Plan: 0015-live-bug-fixes

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Reproduce both bugs on main's build in a browser, reading the downloads back (`check.cjs`).
2. Write the acceptance tests and see 1 (Parquet), 2 and 3 fail on main's code.
3. `src/filter/engine.ts`: a new file name for each `open()`; a fixed output name in `csvOf()`.
4. Rerun both, the unit tests, the approved acceptance tests and the build.

## Files touched
- `src/filter/engine.ts`
- `tests/acceptance/0015-live-bug-fixes/engine.test.ts`
- `changes/0015-live-bug-fixes/`

## Risks
- DuckDB keeps cached bytes of earlier files under their own names until it needs the memory. It is a
  cache it can evict, but opening many very large Parquet files in one tab was not tested.
- 0009 (#22) also edits `engine.ts`; see the merge note in the PR.
