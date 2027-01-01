# Plan: 0022-odd-rows

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. `src/odd/find.ts`: guess each column from the others, score the misses, keep the worst one per row.
2. Try it on public files with planted mistakes (below). Stop here if it finds fewer than half.
3. `src/odd/gather.ts`, `worker.ts`, `protocol.ts`: the whole file as typed arrays, off the main thread.
4. `odd.html`, `src/odd/main.ts`, `reason.ts`, `sql.ts`, `odd.css`: the page, the words, the downloads.
5. Home row, `vite.config.ts`, and `tools/pwa.ts`: optional, as Predict a column is (0011, D7).
6. `check.cjs`: rows 8 to 12 on the built site.

## Files touched
- New: `odd.html`, `src/odd/*`, `tests/odd.test.ts`, `changes/0022-odd-rows/*`, `tests/acceptance/0022-odd-rows/*`
- Changed: `index.html`, `src/home.ts`, `vite.config.ts`, `tools/pwa.ts`, `README.md`
- Approved tests, only for the new home row: 0006 `home.test.ts`, 0007 `pages.test.ts`, 0020 `look.test.ts`
- `src/learn/` is used as it is.

## What changed from the trial in the spec
The first tries on public files showed three weaknesses, so the method is no longer exactly the one in the spec's trial:
- **Misses are weighed by how likely a mistake is**, not only by how unlikely the value is. Otherwise every
  rare value came first. The line for "stands out" moved with it, from 12 to 6 on the new scale.
- **A value in over half of a number column** (0 for none, 999 for never) is taken as a blank.
- **Numbers with at most 20 different values** (ratings, yes as 1) are judged like categories.

Wide files and columns with many values get fewer, bigger learning steps, to stay near a minute.

## Trial on public files
100 mistakes per file (1% of the rows if that is fewer), in columns picked at random: half are a number 10 times
too big or too small, half a category changed to another. "Found" means among that many oddest rows.

| File | Rows × columns | Found | Numbers | Categories | Seconds (Node) |
|---|---|---|---|---|---|
| Superstore sales | 8,399 × 18 | 53 of 84 | 31 of 42 | 22 of 42 | 25 |
| BigMart sales | 14,204 × 12 | 60 of 100 | 27 of 50 | 33 of 50 | 18 |
| Supermarket sales | 1,000 × 15 | 6 of 10 | 5 of 5 | 1 of 5 | 2 |
| IBM employee attrition | 1,470 × 31 | **5 of 15** | 5 of 7 | 0 of 8 | 2 |
| Diamonds | 53,940 × 10 | 51 of 100 | 50 of 50 | 1 of 50 | 33 |
| Bank marketing | 41,188 × 21 | **38 of 100** | 34 of 50 | 4 of 50 | 29 |
| King County house sales | 21,613 × 20 | 64 of 100 | 64 of 100 | none to change | 34 |
| **All** | | **277 of 509 (54%)** | **216 of 304 (71%)** | **61 of 205 (30%)** | |

- It passes the spec's bar of half over all files, and on five of the seven. Two are below it.
- It finds wrong numbers well and wrong categories poorly. Many of the categories have little to do with the
  other columns (the day a bank called, the colour of a diamond), so nothing in the file gives the mistake away.
  The page says so under "what it misses".
- The method was worked out on four other files: California housing, NYC taxis, telco churn and US adult income
  (71 of 100, 25 of 64, 52 of 70 and 31 of 100 in the last run of each). Diamonds, Bank and King County were tried
  once before the last fixes, with other mistakes planted. The first four in the table were new when the method was settled;
  only its speed changed after that.
- Some of its other finds are real flaws in the data: diamonds 0 mm long, and shop items with a visibility of 0.

## Choices the spec left open
- The search starts as soon as a file is open; the list of columns is there to change afterwards.
- "The odd rows only" downloads the 100 in the table, or all that stand out if that is more. In the whole file,
  every row gets its place, and only those rows get a reason.
- A data file dropped on the home page offers this tool wherever it offers Predict a column.

## Risks
- People may take the list as a verdict. The words are "stands out" and "worth a look", never "wrong".
- Memory: the whole file is held as numbers in one tab. Too large gives the plain message from Predict a column.
