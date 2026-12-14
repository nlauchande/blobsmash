# Intent: 0004-demo-lightbox

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-14

## Problem
Change 0003 put the demo video in its own section below the tool. Most first-time visitors
never scroll that far, so they don't see it, and it takes a full screen of the page for
people who come back only to use the tool. Natu compared four placements (mockups in the
project files, `demo-video/placement-options/`) and chose **option B**: a small thumbnail
next to the intro that opens the video in an overlay.

## Outcome
- Next to the intro text (beside it on desktop, under it on mobile) there is a thumbnail of
  the demo with a play badge and "Watch the demo · 0:51".
- Activating it opens the video in an overlay over a dimmed page. It closes with a close
  button, the Escape key, a click on the dimmed area, or the browser's back button, and the
  video stops when it closes.
- The "See it in action" section below the tool is gone from the page flow; the tool and
  "Built so your files stay yours" sit together again.
- The video still loads only when someone presses play, never autoplays, and keeps its
  captions. The thumbnail is a frame that shows the app (the merged PDF), not the title card.
- Visitors who installed the app or used it before in this browser see a quieter version:
  a one-line "Watch the demo" link instead of the thumbnail (Natu asked 2026-12-14). It is
  worked out from what the browser already knows; nothing new is stored about anyone.
- It works with the keyboard, and without JavaScript (the link still opens the overlay).

## Out of scope
- Re-recording the video (it still shows the old "PDFs" wording).
- Autoplay when the overlay opens. Playing starts with the visitor's press.
- Any change to the precache rule from 0003 (the video still isn't kept offline).

## Constraints
- No new dependencies. The Content-Security-Policy does not change (no inline script; the
  overlay code is part of the app bundle).
- The approved acceptance tests of 0003 stay as they are and keep passing.
