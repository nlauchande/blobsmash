# Spec: 0006-task-list-home

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0006-task-list-home`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

Mockups: project files `home-layouts/C-task-list-desktop.png` and `C-task-list-mobile.png`.

## Behaviour

### Home page (`index.html`)
1. The intro `<section class="intro">` has the heading **What do you need to do?**, the line
   "Pick a task, then add your files. It all happens in this tab — **nothing is uploaded**.",
   and the 0004 demo thumbnail (`a.demo-thumb[href="#demo"]`), unchanged.
2. Under the intro is `<nav class="tasks" aria-label="Tasks">` holding a `<ul>`. Each `<li>`
   holds one `<a>` with an icon (`aria-hidden`), the task name, a `<small>` line, and an arrow
   (`aria-hidden`). In this order:
   | Task | Line | Link |
   |---|---|---|
   | Find rows in a big file | CSV, Excel, Parquet or JSON, even too big for Excel | `./filter.html` |
   | Combine files into one | CSVs, Excel workbooks, or PDFs and images | `./combine.html` |
3. The whole row is the link (one tab stop per task). Rows are at least 44 px tall.
4. The home page keeps the 0004 overlay (`section#demo`) and "Built so your files stay yours".
   It has no file input, no kind picker and no drop zone, and loads no tool code: `src/home.ts`
   starts only the demo overlay and the service worker.
5. **Old links:** if the home page opens with `#pdf`, `#csv` or `#excel`, it replaces the
   address with `./combine.html#pdf` (or `#csv`, `#excel`) without adding a history entry.
   Without JavaScript, the hashes do nothing and the list still shows.

### Combine (`combine.html`)
6. `combine.html` holds what `index.html` holds today from the kind picker down (picker, drop
   zone, queue, actions, status), with the same ids, so `src/main.ts` runs unchanged apart from
   its entry point. Its intro is **Smash your files into one.** with today's line. It has no
   demo thumbnail and no overlay; it ends with "Built so your files stay yours".
7. `#pdf`, `#csv` and `#excel` on `combine.html` choose the kind, as on the home page today.

### Both tool pages
8. `combine.html` and `filter.html` drop `<nav class="tools">` and start `<main>` with
   `<a class="back" href="./">← All tasks</a>`.
9. The page `<title>` and meta description name the task ("Combine files into one — blobsmash",
   "Find rows in a big file — blobsmash"). The home page's title becomes "blobsmash — local
   tools for your files".

### Build, offline, install
10. `combine.html` is a Vite input next to `index.html` and `filter.html`, and is precached by
    the service worker like the other pages.
11. The manifest's `file_handlers` action becomes `./combine.html`, so files opened with the
    installed app land on Combine. `start_url` stays `./` (the task list).
12. Unchanged: CSP, dependencies, DuckDB loading only on Filter rows, the precache rule for
    video.

## Edge cases
- A bookmark or LinkedIn link to `blobsmash.com/` now shows the list, one click away from
  Combine. Links with `#pdf`, `#csv` or `#excel` go straight to Combine (item 5).
- An installed app that last cached the old home page updates through the existing "A new
  version of blobsmash is ready" prompt.
- Files dropped on the home page are ignored by the page (the browser's default open is
  prevented, so the visitor doesn't navigate away). See open questions.
- Returning visitors keep the compact demo link (0004 item 5), now on the home page only.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0006-task-list-home/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | `index.html` has `nav.tasks` with two rows in order, each linking to its page, with the names and lines above | `home.test.ts` › task list |
| 2 | `index.html` has no file input, kind picker or drop zone; its script is `src/home.ts`, which imports neither `src/main.ts`'s tool code nor DuckDB | `home.test.ts` › home loads no tool |
| 3 | `index.html` keeps the intro demo thumbnail, the overlay and the how section | `home.test.ts` › demo stays |
| 4 | `oldKindLink('#csv')` returns `./combine.html#csv` (and the same for `#pdf`, `#excel`); other hashes return null | `home.test.ts` › old links |
| 5 | `combine.html` has the kind picker with the "Files into one PDF" first tile, the drop zone, `#status`, and loads `src/main.ts` | `pages.test.ts` › combine page |
| 6 | `combine.html` and `filter.html` have `a.back[href="./"]` and no `nav.tools` | `pages.test.ts` › back link |
| 7 | `vite.config.ts` lists `combine.html`; the precache manifest includes it | `pages.test.ts` › build and offline |
| 8 | The manifest's `file_handlers[0].action` is `./combine.html` and `start_url` is `./` | `pages.test.ts` › install |

The redirect (item 5), focus order and the look on a phone are checked in a real browser with
Playwright; commands, output and screenshots go in the PR.

## Earlier acceptance tests
This change moves things that approved tests of earlier changes look for in `index.html`:

| Change | Test | Why it would fail |
|---|---|---|
| 0002 | `kinds.test.ts` › the first tile | the kind picker moves to `combine.html` |
| 0003 | `demo.test.ts` › placement | the home page has no `#status` line any more |
| 0005 | `pages.test.ts` › tool cards | `nav.tools` is replaced by the task list and back links |

AGENTS.md says agents never edit approved acceptance tests. **Decided by Natu on 2026-12-14
(option A):** approving this spec also approves editing exactly these three tests, and nothing
else in them. The edits are logged in `.sdlc/acceptance-edits.jsonl` and flagged on the PR.

| Test | Edit |
|---|---|
| 0002 › the first tile | read `combine.html` instead of `index.html`; the assertions stay the same |
| 0003 › placement | read `combine.html` for `#status`; on `index.html`, check only that the demo section sits before the how section and inside `<main>` |
| 0005 › tool cards | becomes "back links": `filter.html` (and `combine.html`) have `a.back[href="./"]`, and `index.html` links to both `./filter.html` and `./combine.html` |

(Options not taken: a "Supersedes" rule in AGENTS.md and `gate.py`; or keeping the old markup
on `index.html` so the tests pass unchanged.)

## Open questions
- Should files dropped on the home page do something, for example go to Combine when there are
  several and to Filter rows when there is one? Left out for now to keep the list simple.
- Should the list show a "NEW" badge on the latest task? Not in this change.
