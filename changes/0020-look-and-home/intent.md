# Intent: 0020-look-and-home

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
This is step 4, the last, of the UI review of 31 December 2026.

1. The cream background, matching cards and system font could belong to many sites. Only the orange and
   indigo circles of the logo belong to blobsmash, and only Match's results use them.
2. The three tasks on the home page have small grey icons that say little about what each one does.
3. Three cards explain privacy in general terms. None gives a claim people can test.
4. Dropping a file on the home page does nothing.

## Outcome
- Every page has the new look, in light and dark mode: pale indigo-grey background, white panels, Gabarito
  headings.
- Each task has a picture made from the two circles: pick out, overlap, join.
- The home page makes one claim people can test: "Turn off your wifi. It still works."
- A file dropped on the home page shows the tasks that fit it, and the chosen tool opens with that file.

## Out of scope
- Adding "Predict a column" to the home page. Approved tests fix the list at three tasks.
- A new demo video. The current one shows the old look.
- The Find rows layout (0019), and new icons for the installed app.

## Constraints
Files never leave the browser. No new dependency, no request to another site, no change to the
Content-Security-Policy. Offline use keeps working. Approved acceptance tests stay unchanged.
