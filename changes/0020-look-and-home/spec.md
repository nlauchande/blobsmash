# Spec: 0020-look-and-home

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0020-look-and-home`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Light colours | Background `#f3f3f9`, panels white, lines `#d9d8e6`, control borders `#8a87a3` | From the review. Every text and border pair passes its contrast limit |
| D2 | Dark colours | Today's dark colours stay | They are already a dark indigo-grey |
| D3 | The overlap | Plum in light mode and pale pink in dark mode, as today, now with a thin edge in the background colour | Measured: the overlap is only 1.8:1 against indigo in light mode and 2.2:1 against orange in dark mode. With the edge, the shapes are told apart without relying on colour |
| D4 | What orange and indigo mean | Orange is file A and the one main button; indigo is file B and the keyboard focus. Column types and counts lose their colours | One meaning for each |
| D5 | Heading font | Gabarito (SIL Open Font License), one 33 KB file served from this site, with its licence beside it. Body text stays in the system font | No request to another site, and it is kept for offline use |
| D6 | Demo picture on the home page | **Stays. The review's picture replaced it with a text link** | Approved tests 0004 and 0006 require it, and Natu chose it in 0004. Returning visitors already get the one-line link |
| D7 | How a dropped file reaches the tool | The home page hands it to the site's own service worker, which keeps it in memory, gives it once to the tool that opens, and forgets it after a minute | A file can't be passed through a link. Tried in Chromium: a 700 MB file took under 0.1 s, as it isn't copied. Nothing is written to disk |
| D8 | The privacy claim | "Each tool works offline once you have used it" goes with the headline | Find rows and Match load their 8 MB engine on first use, so the bare claim would be false on a first visit |

**Changed on 2027-01-01, approved by Natu:** Predict a column joined the home page with 0011, so this change
covers four tasks instead of three. `look.test.ts` (four pictures) and `fits.test.ts` (one data file also fits
Predict a column) were edited for it, and nothing else in them.

## Behaviour
1. **All pages** take the colours and the heading font, the browser's own bar and the installed app's
   start screen included.
2. **Home, tasks:** the same four links, names and lines, as panels with pictures. Find rows: a small
   circle taken out of a big one. Match: two circles that overlap.
   Predict a column: a full circle and a dashed one, known and guessed. Combine: two halves joined.
3. **Home, drop:** while a file is held over the page, it says "Drop to see what fits". After the drop, the
   list shows only the tasks that fit, under a line such as "invoice-list.parquet opens with these", with
   "Clear" to get the whole list back. Choosing a task opens it with the file or files loaded.
4. **What fits:**

   | Dropped | Tasks |
   |---|---|
   | One CSV or Excel file | Find rows, Match, Predict a column, Combine |
   | One Parquet, JSON or text file | Find rows, Match, Predict a column |
   | One PDF, image or old `.xls` file | Combine |
   | Two files Match can read | Match, and Combine when both are CSVs or both are workbooks |
   | Several files of one kind Combine takes | Combine |
   | Anything else | None: the line says so and the whole list stays |

5. **Home, privacy:** one headline, "Turn off your wifi. It still works.", with two short paragraphs and the
   link to how it works, in place of the three cards and the note under them.

## Edge cases
- The browser has no service worker yet (the first seconds of a first visit, or some private windows): the
  tool opens and asks for the file again, saying why.
- Reloading the tool page: the file was given once, so the page opens empty, as today.
- Two tabs at once: each drop has its own number in the link, so files never swap. File names are never in
  the link.
- A folder is dropped: the line says to drop the files themselves.
- The font hasn't loaded: headings show in the system font, and nothing moves out of place on a phone.
- No drag and drop, as on phones: the line about dropping is left out, and the list works as today.

## Acceptance tests
Rows 1 to 5 map to tests in `tests/acceptance/0020-look-and-home/`. Rows 6 to 11 need a browser, so
`changes/0020-look-and-home/check.cjs` will check them on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given the colours in light and dark mode, then text has at least 4.5:1 contrast and control borders 3:1 | `look.test.ts` |
| 2 | Given the heading font, then it is a file of this site under 40 KB, with its licence | `look.test.ts` |
| 3 | Given every page and the app manifest, then their theme colours are the page's background | `look.test.ts` |
| 4 | Given the home page, then it has the new claim, when it holds, and a picture for each task | `look.test.ts` |
| 5 | Given each row of the table above, then the tasks offered are those | `fits.test.ts` |
| 6 | Given a CSV dropped on the home page, when any of the four tasks is chosen, then it opens with that file | `check.cjs` drop |
| 7 | Given the service worker isn't there, then the tool asks for the file again | `check.cjs` noworker |
| 8 | Given a dropped file that was opened, when the page is reloaded, then the file is gone, and nothing was stored | `check.cjs` once |
| 9 | Given the network is off after Find rows was used once, then home, Find rows and the heading font work | `check.cjs` offline |
| 10 | Given any page in light, dark and at 390 px, then no request leaves the site and nothing scrolls sideways | `check.cjs` pages |
| 11 | Given Match's circles and the Match picture, then the overlap has an edge in the background colour | `check.cjs` edge |

## Open questions
- **Order.** Suggested: 0019 first, then this. Both change `filter.css`, and this one is rebased after.
