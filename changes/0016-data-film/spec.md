# Spec: 0016-data-film

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0016-data-film`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

Routine: no data leaves the browser, and the CSP, dependencies and gate tooling don't change.

## Behaviour
1. **Read.** The film worker reads the file with blobsmash's own CSV and Excel readers
   (`src/table/csv.ts`, `src/filter/excel.ts`) and keeps each row's number in the file.
2. **Understand.** Ordinary code finds the time column, the main number and the columns that split
   the rows. Rows left out and guesses made are listed under the film.
3. **Look.** It looks for: a change of direction, a line that starts or stops moving, a new level, a
   steady trend, one odd period, one group behind the change, groups that cancel out, groups trading
   places at the top, a yearly season, an odd day of the week, one group holding most of it, and one
   group far from the average. Each is scored by size and must pass a check: leave each period out
   in turn, look at each half alone, or compare with shuffled data.
4. **Tell.** The strongest finding that passes leads. With none, the film shows what was looked for
   and says there is no story. Other findings that passed can be told instead, with one press.
5. **Say.** Sentences are templates. Numbers and names go in only as facts, and a fact is a sum over
   named rows. A template with a number of its own, or a word such as "because", throws an error.
6. **Show.** One set of dots plays the whole film. Each is the same share of the file. The turn floods
   the picture from the point where it happens. Wide at 16:9, tall at 2:3 on phones.
7. **Pause.** Each number in the scene can be pressed: how it was worked out, the exact value, the
   row numbers, the first six rows, and a CSV of all of them.
8. **Voice.** Only voices with `localService` set are used, because the others send text to a server.
   On by default when there is one, off when there is none. The picture waits for a slow voice, for
   at most six seconds a line.
9. **Keep.** A video through `captureStream` and `MediaRecorder` where the browser has both (silent,
   with captions), and a web page of about 35 KB that holds the figures and row numbers, not the rows.

## Edge cases
| Case | What happens |
|---|---|
| Last or first period only partly in the file, or with fewer rows than all others | Left out, with a note |
| Total rows: labelled, unlabelled last line, or a group such as "All regions" that adds up | Left out, with a note |
| "Total" as a name, on full rows and well below the sum of the others | Kept, with a note |
| A start of zero, or a loss | The change is said as an amount, not a percentage |
| A gap between two percentages | Said in points |
| Months without a year, from July to June | Kept in that order |
| A month of rows that looks pasted in twice | Kept, with a note |
| A fitted shape that the first or last figure contradicts | Not told |
| Two currencies, known to it or not | The most used one is kept; the others are left out, with a note |
| Blank or unreadable numbers | Left out, never zero. A low period with blanks can't be called a drop |
| Dates in mixed forms, day or month first | Read one by one; the column settles 03/04, with a note |
| A date centuries away | Left out as a likely typing mistake |
| IDs, phone numbers, codes with leading zeros | Never the main number |
| A column per month | Turned on its side |
| Rates, prices, ratings, percentages | Averaged, never added up |
| Hostile names | Control and direction characters removed, cut to length, only ever drawn as text |
| Fewer than eight usable rows, empty, old .xls | A plain message and no film |
| Less motion asked for | Dots fade between scenes and don't fly |

## Acceptance tests
In `tests/acceptance/0016-data-film/`. More tests are in `tests/film/`, which `npm test` runs.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given 31 made-up files, every number in the film can be worked out again from the file's text and its row numbers | numbers.test.ts |
| 2 | The rows behind a number are the ones its explanation names | numbers.test.ts |
| 3 | Rows are shown and saved unchanged, with their row numbers | numbers.test.ts |
| 4 | No number outside a fact, and no word about why | numbers.test.ts |
| 5 | The planted story leads in 15 files, and none is told in 3 without one | story.test.ts |
| 6 | With no story, the film says so and shows what was looked for | story.test.ts |
| 7 | Six scenes, one turn, 50 to 70 seconds, the same film every time | story.test.ts |
| 8 | The sample is told right in spite of its traps | story.test.ts |
| 9 | The page is built, and every element its code asks for exists | page.test.ts |
| 10 | The page is not on the home list | page.test.ts |
| 11 | The CSP is unchanged; no network call, address or HTML from text in `src/film` | page.test.ts |
| 12 | Only voices on the device are used | page.test.ts |

## Open questions
1. A season and a trend together: the film tells one and lists the other. Is that enough?
2. Should the video always be wide? Now it has the shape of the page it is saved from.
3. The film's text is English only. Portuguese would need its own templates, not a translation layer.
4. If this is kept, where does it go on the home list, and should Filter and Match hand it their result?
