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
300 shapeless files of other sizes and grains (`tests/film/noise.test.ts`): at most 3 may be given a
story. A run on 400, before the first freeze, gave 3, all of them files with 12 yearly rows.
