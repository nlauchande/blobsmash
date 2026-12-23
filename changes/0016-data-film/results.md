# Did it pick the right story?

All files are made up, by the same agent that wrote the rules. Right means the planted story leads
and the film names the right group or period. Missed means "no story" when there was one. Wrong is
any other story.

| Set | When it was run | Planted: right / wrong / missed | No story: left alone / given one |
|---|---|---|---|
| Dev, 15 + 3 files | While tuning | 15 / 0 / 0 | 3 / 0 |
| Held out 1, 12 + 4 files | Once, rules frozen at 3a4314a | **7 / 1 / 4** | **4 / 0** |
| Held out 2, 10 + 3 files | Once, rules frozen again at c279127 | **9 / 0 / 1** | **3 / 0** |

With 20 versions of each file in held out 2 (other random numbers): 176 right, 0 wrong and 24 missed
out of 200, and 4 of 60 empty files were given a story.

## What went wrong
- **Held out 1.** Three were missed because less than a year or so of data was summed by month when
  weeks would have shown it. One was missed because only busy days of the week were looked for, not
  quiet ones. One was wrong: a shrinking group passed by one that stood still was told as "trading
  places". All five were fixed, which spent this set, so held out 2 was written.
- **Held out 2.** `one-crop` was missed because the check compared odd rows with even rows, and the
  file alternates. The four false stories were weeks where a shop's number was blank, which looked
  like a drop. Both were fixed after the run. No third set was written, so those two fixes have not
  been tried on files they had not seen.
- **Still missed at times** (20 versions each, today's rules): `slow-courier` 1, `winter-heating` 2,
  `slow-climb-noisy` 2.

## Pure noise
300 shapeless files of other sizes and grains (`tests/film/noise.test.ts`), none with more than one
column of names: at most 3 may be given a story. A run on 400, before the first freeze, gave 3, all of them files with 12 yearly rows.

**That is too kind.** A second reader made 1,225 other files of random numbers, some with several
columns of names. Given a story, all of them false:

| Rows | 1 column of names | 3 columns | 6 columns |
|---|---|---|---|
| 80 or more | 6 of 339 | 9 of 383 | 17 of 301 |
| 30 | 7 of 70 | 10 of 65 | 21 of 67 |

Each extra column is another chance to find a story by luck, and nothing allows for that yet. Don't
trust a group story from a file of 30 rows.

## What the second reader broke
Files made to fool it, each now a test in `tests/film/second-read.test.ts`. Fixed: a turn "down" to a
figure that was higher, an odd month that was only odd beside its neighbours, 0 and "Exactly 0.03" for
small rates, 325 for `0,325`, currencies it didn't know added up, one stray `%` making a column of
amounts percentages, "∞% more" from a start of nothing, an unnamed total line under a column per month,
a brand called Total thrown out, July to June years put in January order, and a file with weeks of
zeros failing with an error. After the fixes the three sets above give the same marks as before.

Not fixed:
- A number that is a level, such as active users each day, stock or cumulative sales, is added up over
  the days of a month unless its name is one it knows (rate, balance, price and so on).
- A group that stops being reported for more than one period at the end looks like a drop to zero.
- Percentages are averaged row by row. A small row counts as much as a big one.
