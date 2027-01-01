# Spec: 0021-save-model

Status: approved
*Approved by Natu on 2027-01-01, in the project chat, with all the open proposals.*
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0021-save-model`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

The file can hold personal values from the person's data. It is only written to their own device, when
they press Save, after the page has listed those values.

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | The file | `<column>-model.blobsmash`, plain JSON text inside | Its own ending keeps it apart from JSON data files. Anyone can open it in a text editor and see what it holds |
| D2 | What it holds | The model, its column names, the score, the number of training rows, the date and the training file's name | What is needed to guess, and to judge whether to trust it |
| D3 | What is left out | Every row, the real answers of the test rows, and the table of mix-ups | Not needed to guess. The report keeps up to 400 real answers for its picture, so it can't be saved whole |
| D4 | Values from the data | Category values the model uses are saved, and **listed on the page before saving** | It can't guess without them, and they can be names of people or places |
| D5 | Opening | Every part is checked before use, and nothing in the file is ever run | The file may come from someone else |
| D6 | Old models | Always opened, with their date in view. No expiry | The page can't know when the world has changed |

## Size
Measured by saving real models with a trial version of the code: 0.14 MB for 45 rounds over five answers,
0.09 MB for 120 rounds of numbers, 0.01 MB for a straight-line model, and 4.45 MB for 400 rounds over eight
answers. They are small enough to leave uncompressed.

## Behaviour
1. **Saving.** Under the result: "Save this model", with a line such as "The file holds no rows. It does
   hold these values from your data", then the values per column in a fold. Limits between number ranges are
   in the file too, and the line says so, since they sit close to real values.
2. **Opening.** The first screen has "Open a saved model" beside "Choose a file". A `.blobsmash` file can
   also be dropped anywhere on the page.
3. **Once open**, the page shows one card: "Predicts “churn”. Right 81% of the time on 1,127 rows it had
   never seen", the simple guess, then "Trained on 3 January 2027 on customers.csv, 4,508 rows". Below it is
   the same "fill in another file" card as after training.
4. **Filling in** works as in 0011: columns are found by name, and missing or changed columns stop with the
   same messages. New values are counted against those the model knows.
5. **"Choose a file"** drops the opened model and starts afresh.

## Edge cases
- Not a model, cut short, or edited so that it no longer fits together (a tree that loops, a column that
  isn't there): "This isn't a model file, or it is damaged." The page never hangs.
- Saved by a newer version of blobsmash: the page says so and asks to reload while online.
- Over 50 MB: refused without reading it.
- A value too rare for the model to use isn't saved, and counts as new when it turns up in a second file.
- A model dropped while another is open replaces it. Training still running is cancelled.
- Names in the file are shown as text, never as HTML.

## Acceptance tests
Rows 1 to 7 map to tests in `tests/acceptance/0021-save-model/`. Rows 8 to 11 need a browser, so
`changes/0021-save-model/check.cjs` will check them on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given a model for two answers, three answers, a straight line, or numbers with dates and blanks, when saved and opened, then its guesses are exactly the same | `saved.test.ts` |
| 2 | Given trees or a straight-line model, then both can be saved | `saved.test.ts` |
| 3 | Given a saved model, then it has the score, without the test rows' real answers | `saved.test.ts` |
| 4 | Given a saved model, then the values from the data inside it are listed by column | `saved.test.ts` |
| 5 | Given a file that isn't a model, is cut short or is newer, then it is refused in words | `saved.test.ts` |
| 6 | Given a damaged or hostile file, then it is refused and nothing hangs | `saved.test.ts` |
| 7 | The page has both buttons and the place for what the file holds | `pages.test.ts` |
| 8 | Given a model saved in one tab, when opened in a new one and a file is filled in, then the download equals the one made before saving | `check.cjs` roundtrip |
| 9 | Given the second file lacks a column, then the message names it | `check.cjs` missing |
| 10 | Given the network is off after one use, then saving and opening work, and no request ever left the site | `check.cjs` offline |
| 11 | Given light, dark and a 390 px phone, then nothing scrolls sideways | `check.cjs` looks |

## Open questions
None.
