# Intent: 0008-match-large-files

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-15

## Problem
Natu tried Match two files on blobsmash.com with two 10-million-row Parquet files (a beer shop's
and an ice cream shop's customers). Both files opened in seconds, then nothing appeared: no
goals, no key, no message. In a reproduction the setup took 6½ minutes to show, because it
tried six key pairs on the full data (about 20 full passes over both files) before showing
anything. The shops store ID numbers differently ("600101 0000 037" and "6001010000037"), and
key cleaning only trims the ends, so those IDs would not match. Running a match on two 10M-row
files then runs out of the browser's memory (about 3 GB) with a raw DuckDB error.

## Outcome
- With two 10M-row files, the setup shows as soon as both files are open, and the count box says
  it is counting until the counts arrive.
- The counts and duplicate warnings for a key come from one pass over each file, and switching
  goals does not count again.
- Key cleaning also ignores spaces inside a key, so the two shops' ID numbers match
  (3,000,000 customers in both).
- If a match runs out of memory, the page says so in plain words.

## Out of scope
- Making the match itself fit two 10M-row files in memory (the result is held whole today).
  That needs a leaner way to hold the result and is proposed as a separate change.
- Fuzzy matching, many-to-one reconciliation.

## Constraints
- Files never leave the browser; CSP, dependencies and offline behaviour unchanged.
- The approved 0007 acceptance tests keep passing unchanged.
