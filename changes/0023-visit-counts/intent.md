# Intent: 0023-visit-counts

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
Natu asked for analytics on blobsmash. Today nothing shows how many people visit, which tools they open,
whether they get a result, or which sites send them.

The site also promises "no analytics", and the browser blocks the page from contacting any other site. So
counting changes a promise people may have relied on.

## Outcome
- Natu can see, per day: visits to each page, how often each tool gives a result, and the sites people came
  from.
- Nothing about a visitor's file is ever sent: no name, contents, column names, size or type.
- Every sentence that says otherwise is corrected in the same pull request as the counting, so the site is
  never live with an untrue claim.
- Anyone can turn the counting off, and every tool works the same with it off, blocked or offline.

## Out of scope
- Following one person across visits, recordings, heatmaps, adverts, error reports.
- Counting visits that happen offline.
- Counting on copies of blobsmash that other people host.

## Constraints
No cookies. No code from another site. No new dependency. Offline use keeps working.
This changes the Content-Security-Policy and a rule in `AGENTS.md`, so it is higher risk under the repo's rules.
