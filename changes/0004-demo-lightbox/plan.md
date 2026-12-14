# Plan: 0004-demo-lightbox

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. `public/demo/thumb.jpg` from the 21 s frame (`ffmpeg -ss 21 … -vf scale=480:-2 -q:v 5`).
2. Acceptance tests in `tests/acceptance/0004-demo-lightbox/lightbox.test.ts`.
3. `index.html`: thumbnail in the intro, overlay attributes and close link on `#demo`.
4. `src/style.css`: two-column intro, thumbnail, overlay.
5. `src/ui/demo.ts` (new) and one line in `src/main.ts` to start it.
6. `README.md`: one line.
7. Run `npm test`, the 0003 and 0004 acceptance tests, `npm run build`,
   `python scripts/gate.py check` and a Playwright pass (desktop, mobile, keyboard, back).

## Files touched
- `public/demo/thumb.jpg` (new), `src/ui/demo.ts` (new)
- `index.html`, `src/style.css`, `src/main.ts`, `README.md`
- `tests/acceptance/0004-demo-lightbox/lightbox.test.ts` (new)

## Risks
- Focus or scroll glitches in Safari (not tested here; only Chromium is available).
- 0003's tests pin the section's place and the video markup; keeping both in place avoids
  editing approved tests.
