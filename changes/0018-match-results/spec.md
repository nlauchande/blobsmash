# Spec: 0018-match-results

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0018-match-results`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Split "differ" | "Different amount" if any number check failed, else "other difference" ("different date" when only dates were checked besides numbers) | Money first. A row with both faults counts once, under amount |
| D2 | What the files are called | "A" and "B" with their colours, and the file names in the setup line | The mockup's "bank" and "ERP" can't be worked out from any file name |
| D3 | Circle sizes | Fixed, not to scale | With 284 rows in both and 8 and 15 outside, true sizes would be two circles on top of each other |
| D4 | Colours | A is today's orange, B today's indigo, the overlap a new `--both` | Fits today's look and the later one |
| D5 | Excel report | "Differ" becomes two sheets, one per group. **This changes the report's layout** | Same groups on the page and in the file |

## Behaviour
1. **After "Match files"**, the setup folds into one line: both file names with their colour, the key, and
   for Reconcile the checks. Focus moves to the result. "Change setup" opens the setup again with
   everything as it was; changing something clears the result, as today.
2. **Circles** (Compare and Reconcile): only in A, in both, only in B. For Reconcile the overlap shows
   "agree" and "differ". The picture has a text version for screen readers.
3. **The gap** (Reconcile, when a number is checked): "A is lower than B by 252,037.83", then the main
   cause, then one line per part that isn't zero, largest first, each as A − B. The parts add up to the gap.
4. **Main cause:** the part that pulls furthest in the gap's own direction.
5. **Groups** are buttons in one row, in this order: different amount, other difference, only in A, only
   in B, duplicate keys, agree. Empty groups are left out. The first one is open to begin with.
6. **Different amount** lists one row per failed number check, largest difference first, whatever its sign.
   Amounts have thousands separators and line up on the right. Downloads keep plain numbers.

## Edge cases
- The totals agree: "The totals agree", even when parts cancel out. Those parts are still listed.
- No number is checked: no gap panel. "Different amount" is left out.
- Nothing differs: the first group that has rows is open.
- A match fails: the setup stays open, with the message.
- Narrow phones: the circles sit above the gap, and the page never scrolls sideways.

## Acceptance tests
Rows 1 to 4 map to tests in `tests/acceptance/0018-match-results/`. Rows 5 to 9 need a laid-out page, so
`changes/0018-match-results/check.cjs` will check them in a browser on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given rows with a failed amount, a failed date, or both, when they are grouped, then the first and last are "amount" and the other is "other" | `groups.test.ts` |
| 2 | Given amounts that differ by -500, 2 and 100, when they are listed, then the order is -500, 100, 2 | `groups.test.ts` |
| 3 | Given the sample's parts, when the gap is explained, then A is lower by 252,037.83, the main cause is "only in B", and the parts add up | `gap.test.ts` |
| 4 | Given text on the circles, in light and dark, then its contrast is at least 4.5:1 | `contrast.test.ts` |
| 5 | Given a 1280 × 800 screen, when the sample is reconciled, then the circles, the gap and the first listed row are in view | `check.cjs` view |
| 6 | Given a result, when "Change setup" is pressed, then the setup is as it was; when a check is changed, then the result goes away | `check.cjs` setup |
| 7 | Given the sample, then the groups read 19 different amount and 160 different date, and the CSV of the first has 19 rows | `check.cjs` groups |
| 8 | Given a 390 px phone, then the page does not scroll sideways | `check.cjs` phone |
| 9 | Given the sample, when the Excel report is downloaded, then it has a sheet for each group on the page | `check.cjs` report |

## Open questions
- **Order with 0009-match-10m.** Its code is written and changes how results are read, in the same file.
  The new logic here goes in files of its own (`src/match/gap.ts`, `src/match/circles.ts`) to keep the
  overlap small. Suggested: build this on main now, and rebase 0009 after it.
