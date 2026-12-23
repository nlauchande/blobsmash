# Intent: 0014-detective

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-23

This is an agent's draft of what the owner asked for. It has not been confirmed.

## Problem
Someone gets a folder of files from a client, an accountant or five different systems. Before
they can use any of it they have to open each file, work out what it is, fix its dates, spaces
and numbers, and guess which column in one file matches which column in another. Blobsmash's tools
each do one job on files the person already understands. Nothing helps with the first question:
"what have I got here?"

## Outcome
- A new page, `detective.html`. The person drops a messy folder on it (or picks a folder, or
  several files). CSV, Excel, Parquet and JSON are read; anything else is listed and named. One bad
  file never stops the rest.
- For each table it says in plain words what the file is probably about and why, what each column
  holds, and what it cleaned. Every cleaning step has a reason, a count, examples and a switch.
- It suggests how the files join, with the rows that match and the ones that don't. The person
  accepts or rejects each one.
- It asks instead of guessing when 03/04/2025 could be either day.
- The original files are never changed. The person downloads cleaned CSVs, a joined table and a
  report of every step.
- How often it is right is measured on made-up folders with known answers, including a set kept
  aside until the rules were finished, and the numbers are published, poor ones included.

## Out of scope
- A link on the home page: approved tests of 0006 and 0007 fix its list at three tools.
- A machine-learning model (0011) or asking questions in words (0012).
- Editing cells by hand, fuzzy joins, joins on more than one column, writing Excel files.

## Constraints
- Everything runs in the browser, offline after first use, with the CSP unchanged and no new
  dependency. `src/filter/engine.ts` is used through its public methods and not edited.
- `index.html` and approved acceptance tests stay as they are.
