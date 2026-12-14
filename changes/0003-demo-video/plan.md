# Plan: 0003-demo-video

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Encode the video, poster and captions into `public/demo/` (ffmpeg commands in the PR).
2. Acceptance tests in `tests/acceptance/0003-demo-video/demo.test.ts`.
3. `tools/pwa.ts`: leave video files out of the precache list; unit test in `tests/pwa.test.ts`.
4. `index.html`: the `#demo` section and the intro link. `src/style.css`: `.demo` styles.
5. `README.md`: mention the demo.
6. Run `python scripts/gate.py check`, `python scripts/gate.py test`, `npm test`,
   `npm run build`, and check the built page in a browser.

## Files touched
- `public/demo/blobsmash-demo.mp4`, `public/demo/poster.jpg`, `public/demo/captions.vtt` (new)
- `index.html`, `src/style.css`, `tools/pwa.ts`, `tests/pwa.test.ts`, `README.md`
- `tests/acceptance/0003-demo-video/demo.test.ts` (new)

## Risks
- A 1.7 MB binary in git history. Acceptable once; re-recording should replace, not add.
- If the video isn't precached and someone opens the installed app offline, play fails. Spec
  item 10 accepts that.
