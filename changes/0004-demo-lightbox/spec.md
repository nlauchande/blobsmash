# Spec: 0004-demo-lightbox

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0004-demo-lightbox`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

This replaces how 0003 shows the video (spec items 4, 6, 7 and 8 there). Everything else in
0003 holds: the files in `public/demo/`, the `<video>` element and its attributes, captions,
the precache rule and the CSP. 0003's acceptance tests are unchanged and still pass.

## Behaviour

### The thumbnail
1. `public/demo/thumb.jpg`: the frame at 21 s (the merged PDF's six pages, opened on screen),
   480×270, under 40 KB. It is precached like other small files.
2. The intro `<section class="intro">` ends with `<a class="demo-thumb" href="#demo">`
   holding `<img src="./demo/thumb.jpg" alt="…">` (width and height set, so the page doesn't
   jump) and a label with a play badge and the text **Watch the demo · 0:51**.
3. Desktop (wider than 40rem): the intro is two columns, the text on the left and the
   thumbnail (13rem wide) on the right, aligned to the bottom of the text; the heading spans
   both. Narrower: the thumbnail sits under the text, up to 15rem wide.
4. The 0003 text link "Watch the 51-second demo" is removed (the thumbnail replaces it).
5. **Returning or installed visitors** see a quieter version. When the page starts,
   `src/ui/demo.ts` treats the visitor as returning if any of these is true, and then adds
   `demo-thumb--compact` to the thumbnail link, which hides the image and shows only
   "▶ Watch the demo · 0:51" as a text link under the intro text (one column):
   - the app runs installed: `matchMedia('(display-mode: standalone)')` matches, or
     `navigator.standalone` is `true` (iOS);
   - the offline service worker already controls the page (`navigator.serviceWorker.controller`),
     which only happens after an earlier visit in this browser.
   Nothing new is stored: no cookie, no `localStorage`. Clearing site data makes the visitor
   new again. Without JavaScript everyone sees the thumbnail.

### The overlay
6. `<section class="demo" id="demo">` stays where it is in `<main>` (after the status line,
   before "Built so your files stay yours"), so 0003's placement test holds, but it is now
   the overlay: `role="dialog"`, `aria-modal="true"`, `aria-labelledby="demo-title"`. Its
   heading **See it in action** is visually hidden. It holds a close link
   (`<a class="demo__close" href="#" aria-label="Close the demo">`), the 0003 `<video>`
   unchanged, and the 0003 note.
7. Closed, the section is not shown (`display: none`) and takes no space. Open, it covers the
   viewport (`position: fixed`), the page behind is dimmed and doesn't scroll, and the video
   is centred, up to 60rem wide, keeping 16:9.
8. **With JavaScript** (`src/ui/demo.ts`, started from `src/main.ts`):
   - Activating any `a[href="#demo"]` opens the overlay without scrolling the page, adds a
     history entry (`#demo`), and moves focus to the close link.
   - The close link, Escape, and a click on the dimmed area outside the video close it. If
     the overlay added the history entry, closing goes back one entry; otherwise it removes
     `#demo` from the address without reloading or scrolling.
   - The back button closes it (and forward reopens it).
   - Closing pauses the video and returns focus to the thumbnail.
   - Opening the page at `…/#demo` opens the overlay.
   - Tab stays inside the overlay while it is open (close link → video controls).
9. **Without JavaScript**, the section shows while it is the URL's target (`.demo:target`),
   so the thumbnail link still opens it and the close link (`#`) closes it.
10. A `#demo` hash is not a kind, so the kind picker ignores it (`followLink` only reacts to
   `#pdf`, `#csv`, `#excel`).

### Unchanged
11. Content-Security-Policy, dependencies, precache rule, video encoding, captions.

## Edge cases
- Offline: the thumbnail is precached and the overlay opens; the video itself fails to load,
  as in 0003.
- Reduced motion: no animation is added, so nothing to turn off.
- Open while a merge is running: the overlay doesn't touch the tool's state.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0004-demo-lightbox/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | `thumb.jpg` exists, is a JPEG, is under 40 KB, and is 480×270 | `lightbox.test.ts` › thumbnail file |
| 2 | The intro holds `a.demo-thumb[href="#demo"]` with an `img` of `./demo/thumb.jpg` that has alt text, width and height, and the label "Watch the demo · 0:51"; the old text link is gone | `lightbox.test.ts` › intro thumbnail |
| 3 | `section#demo` is a modal dialog labelled by its heading, has the close link, and still holds the 0003 video | `lightbox.test.ts` › overlay markup |
| 4 | The stylesheet hides `.demo` by default and shows it for `.demo:target` and `.demo--open` | `lightbox.test.ts` › overlay styles |
| 5 | `src/main.ts` starts the overlay code from `src/ui/demo.ts`; the built page has no inline script | `lightbox.test.ts` › wiring |
| 6 | The thumbnail is precached; the video is not | `lightbox.test.ts` › precache |
| 7 | `isReturning` is true when installed (standalone) or when a service worker controls the page, false otherwise | `lightbox.test.ts` › returning visitors |
| 8 | The stylesheet's compact thumbnail hides the image | `lightbox.test.ts` › compact styles |

Behaviour in items 5 and 8 (returning visitors, focus, Escape, back button, pause) is checked in a real browser with
Playwright; the commands and output go in the PR.

## Open questions
- None from the mockups. The video still shows the old "PDFs" wording (see 0003).
