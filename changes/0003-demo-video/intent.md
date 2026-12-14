# Intent: 0003-demo-video

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-14

## Problem
A first-time visitor sees a drop zone and three tiles, but not what blobsmash does with their
files until they try it. A 51-second narrated demo already exists (made 2026-12-13: offline
start, then a PDF, a CSV and an Excel merge, each result opened on screen, narrated in Natu's
own voice). Natu asked for it to be on the page "wherever it makes sense".

## Outcome
- The page shows the demo video in its own section, **after** the tool and **before**
  "Built so your files stay yours", so the tool stays the first thing on the page.
- The intro has a short link that jumps down to it.
- The video never plays by itself and nothing of it downloads until the visitor presses play,
  apart from a small poster image.
- The video has English captions.
- The video is served from this site. No YouTube or other embed, and the
  Content-Security-Policy does not change.

## Out of scope
- Re-recording the demo with today's wording (the video shows the old "PDFs" tile; the site
  now says "Files").
- More videos, or one per kind.
- Autoplay, looping or a muted hero video.

## Constraints
- Files never leave the browser, and the page only talks to its own origin.
- "Lightweight": the video is re-encoded small (720p, about 1.7 MB) and the page doesn't
  fetch it until play.
- "Offline": AGENTS.md says every new runtime file is precached. This change asks for one
  exception: the video file itself is **not** precached, so installing the app doesn't cost
  every visitor 1.7 MB for a video they may never play. The poster and captions are precached,
  and offline the section still shows the poster and a note.
