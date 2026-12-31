# Spec: 0017-ui-fixes

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0017-ui-fixes`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | How to notice a failed engine download | The page fetches the engine file itself first and checks it arrived whole, then starts DuckDB, which reads it from the browser's cache | When DuckDB's own download fails, its worker never answers, so there is nothing to catch |
| D2 | Which sign to use | A − B everywhere, in the table, the CSV and the Excel report | The totals, groups and gap already use it. **This changes the sign, and the heading, of one column in reconcile downloads** |
| D3 | Tool page width | Up to 64rem for Find rows and Match; Combine and home keep 44rem | It is what `filter.css` already asks for. A wider two-column layout comes later |
| D4 | Combine on a phone (up to 40rem wide) | File name and page size fold behind one "Change" line; the type picker is one row of three | Leaves the button in reach and the files in view |
| D5 | Home demo picture | Stays, aligned with the top of the text | Approved tests 0004 and 0006 require the picture; only the hole is a fault |

## Behaviour
1. **Engine download fails** (network error, error status, or a file cut short): the page says "The query
   engine didn't download. Check your connection and try again." with a "Try again" button. The button
   opens the same file again; in Match, it does so for each file that failed. If the browser says it is
   offline, today's offline message is kept, with the same button.
2. **Width:** Find rows, Match, and their header and footer line up at up to 64rem.
3. **Signs:** the "differ" column is headed "A − B" and holds A minus B. Dates give days the same way:
   A on 3 Nov and B on 1 Nov is "2 days".
4. **Combine on a phone:** the save bar shows one line, such as "merged.pdf, A4", with "Change", and the
   button. "Change" shows the name and page size fields; it is a real button with `aria-expanded`.
5. **Smaller fixes:**
   - "Save as" has one border.
   - On a phone, tool pages use the same side margin as the logo.
   - The home text starts directly under the headline.
   - Text boxes, menus and "Save as" use a new `--control` border colour with at least 3:1 contrast against
     both `--surface` and `--paper`, in light and dark. Panels keep `--line`.
   - The duplicate-key note uses a neutral background, not the error colour.
   - The time to read a file is no longer shown.

## Edge cases
- "Try again" fails again: the same message and button return.
- Another file is opened after a failure: it works, and the button goes away.
- The engine is already cached: no visible change, and no second download over the network.
- CSVs have no page size, so the folded line shows only the file name.
- Tables wider than 64rem still scroll inside their box, not the page.

## Acceptance tests
Rows 1 to 3 map to tests in `tests/acceptance/0017-ui-fixes/`. Rows 4 to 10 need a laid-out page, so
`changes/0017-ui-fixes/check.cjs` checks them in a browser on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given the engine download fails, returns an error status or is cut short, when the engine is fetched, then it rejects with an `OpenError`; a whole file resolves | `engine-file.test.ts` |
| 2 | Given amounts and dates that differ, when the difference is worked out, then it is A minus B | `difference.test.ts` |
| 3 | Given light and dark colours, then `--control` has at least 3:1 contrast on `--surface` and `--paper` | `contrast.test.ts` |
| 4 | Given the engine is blocked, when a file is opened, then Find rows and Match show the message and "Try again"; once unblocked, the button opens the file | `check.cjs` engine |
| 5 | Given a 1280 px screen, when the sample is reconciled, then every column fits and the last is "A − B" | `check.cjs` width |
| 6 | Given a 390 × 844 phone, when three files are added to Combine, then the first is fully above the save bar | `check.cjs` phone |
| 7 | Given a 390 px phone, then tool page text lines up with the logo and the page does not scroll sideways | `check.cjs` margins |
| 8 | Given an open file, then the "Save as" input has no border of its own | `check.cjs` saveas |
| 9 | Given a 1280 px screen, then the home text starts within 24 px of the headline | `check.cjs` home |
| 10 | Given an open file, then the page does not show a read time | `check.cjs` readtime |

## Open questions
- **0009-match-10m** also rewrites `src/match/main.ts` and is still a draft. Whichever merges second needs
  a rebase. This change is smaller, so the suggestion is to merge it first.
