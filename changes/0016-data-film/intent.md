# Intent: 0016-data-film

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @
**Date:** 2026-12-23

Written by an agent as an overnight prototype. Nobody has approved it.

## Problem
People get a CSV or Excel file and have to make sense of it, or explain it to someone else. A chart
shows everything at once and says nothing. Tools that write a story for you often make up numbers,
or find a story where there is none.

## Outcome
- On `film.html`, someone drops in a CSV or Excel file and gets a film of about a minute: what this
  file is, the ordinary part, the turn, who is behind it, a check, and what to look at next.
- Every number in it comes from named rows. Pausing shows how it was worked out and the rows.
- When a file has no story, the film says so.
- It never says why something happened.
- It plays, pauses, scrubs, starts over, and reads itself out loud with a voice on the device.
- It can be saved as a video or as one web page.
- Nothing leaves the browser, and it works offline.

## Out of scope
- A place on the home page's task list. Other drafts edit that list.
- Parquet and JSON files, more than one file, and editing the script.
- Languages other than English.
- Links between two numbers in the same file (price against sales).

## Constraints
- No new dependency. The Content-Security-Policy stays as it is.
- New files only, apart from one line in `vite.config.ts` so the page is built.
