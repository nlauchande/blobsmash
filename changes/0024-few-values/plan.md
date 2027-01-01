# Plan: 0024-few-values

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. `src/odd/find.ts`: a column can have two goals. With 3 to 20 different numbers, it is judged as
   categories, and its seldom used values by size as well.
2. Run the tests of 0022 and 0024, the trial files of 0022, and 0022's `check.cjs` on the built site.

## Files touched
- Changed: `src/odd/find.ts`
- New: `changes/0024-few-values/*`, `tests/acceptance/0024-few-values/*`

## Risks
- More false alarms. Only values in at most 2 rows, or 0.2% of them, are judged by size.
- Time: such a column with a seldom used value is learned twice.
