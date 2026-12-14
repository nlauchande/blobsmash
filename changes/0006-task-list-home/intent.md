# Intent: 0006-task-list-home

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-14

## Problem
The home page is the Combine tool, with tool cards above it. Before seeing anything useful, a
first-time visitor picks a tool, then a file type, then files. Every new tool (Match two files
is next) adds another card to the same page, so blobsmash looks like it does more and more on
one screen. A UX review (Claude Doc "Blobsmash UX review and monetization", 2026-12-14) found
this is what makes it feel like it "does too much".

Natu compared five home layouts (mockups in project files `home-layouts/`) and on 2026-12-14
chose **layout C**: the home page is a short list of tasks in plain words, and each task opens
its own page. New tasks are added to the list over time.

## Outcome
- `blobsmash.com/` shows a headline ("What do you need to do?"), the privacy line, and a list
  of tasks. Each row has an icon, a task in plain words, one line on what it handles, and an
  arrow. Today there are two rows:
  - **Find rows in a big file** → Filter rows (`filter.html`)
  - **Combine files into one** → Combine (`combine.html`)
- The Combine tool moves, unchanged, to `combine.html`, with its own intro ("Smash your files
  into one.").
- The tool pages lose the tool cards and get a "← All tasks" link back to the list instead.
- The demo thumbnail and overlay and "Built so your files stay yours" stay on the home page.
- Old links keep working: `blobsmash.com/#pdf`, `#csv` and `#excel` open Combine with that
  kind chosen. Files opened with the installed app ("Open with blobsmash") still reach Combine.
- Everything still works offline after the first visit, including the new page.
- Adding a task later (Match two files, change 0007) means adding one row and one page.

## Out of scope
- Match two files and its list row (change 0007).
- A "More" row for PDF tools or Labs (added when there is something to put there).
- Dropping files straight onto the home page (see open questions in the spec).
- Re-recording the demo video.

## Constraints
- No new dependencies. The Content-Security-Policy does not change.
- DuckDB still never loads on the home page or on Combine.
- Approved acceptance tests of earlier changes assume the Combine tool lives in `index.html`
  and that both pages show tool cards. Natu chose on 2026-12-14 to approve editing exactly those
  three tests as part of this change (listed in the spec under "Earlier acceptance tests").
