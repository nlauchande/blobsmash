# Intent: 0025-help-pages

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
blobsmash.com has five tools and no instructions. People have to work out by themselves which tool they need,
what a result such as "B is lower than A by 9,929.79" means, and what each tool can't do. Natu, 2027-01-01:
"let's advance with the docs that's what the users need the most at this stage", and "Let's also maybe have
videos for each feature".

The guides themselves are written, in `docs/help/` (PR 38). On GitHub, few users will find them.

## Outcome
- The guides are pages of blobsmash.com, in the site's look, and work offline.
- Every page has a Help link, and every tool links to its own guide.
- Each example can be watched as a short clip and followed with sample files.

## Out of scope
- A search box, and guides in other languages.
- A new version of the narrated demo on the home page.
- Changes to the tools themselves.

## Constraints
No request to another site, no change to the Content-Security-Policy and no new runtime dependency. People who
don't play a clip don't download it. Approved acceptance tests stay unchanged.
