# Spec: 0003-demo-video

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0003-demo-video`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Behaviour

### Files
1. `public/demo/blobsmash-demo.mp4`: the Natu-voice demo
   (`demo-video/blobsmash-demo-natu-voice.mp4` in the project files) re-encoded to H.264
   1280×720, CRF 30, AAC mono 64 kbit/s, with `+faststart` so it starts streaming at once.
   It is under 2.5 MB (1.68 MB today; the source is 5.8 MB).
2. `public/demo/poster.jpg`: the title card (frame at 1 s), about 21 KB.
3. `public/demo/captions.vtt`: WebVTT captions, one cue per narrated line (nine cues), timed
   from the audio's pauses, text from `demo-video/pipeline/narration.json`.

### The page
4. A new `<section class="demo" id="demo">` sits in `<main>` after the status lines and before
   the "Built so your files stay yours" section. Its heading is **See it in action**.
5. It holds one `<video>` with `controls`, `preload="none"`, `playsinline`,
   `poster="./demo/poster.jpg"`, `width="1280" height="720"` (so the page doesn't jump when
   it loads), a `<source src="./demo/blobsmash-demo.mp4" type="video/mp4">`, and a
   `<track kind="captions" srclang="en" label="English" src="./demo/captions.vtt">`. It has
   no `autoplay`, `muted` or `loop`. Captions are off until the visitor turns them on.
6. Under it, a short note: "51 seconds, with sound and captions. The video streams from this
   site; the tool above works offline without it."
7. The intro paragraph gets a link **Watch the 51-second demo** to `#demo`.
8. The video is as wide as the content column, with rounded corners and the same border as
   the "how" cards, in light and dark mode.

### Offline
9. `precacheManifest` in `tools/pwa.ts` leaves out video files (`.mp4`, `.webm`), so the
   service worker doesn't download the video at install. The poster and captions are
   precached like every other file.
10. Offline, a press of play fails quietly (the browser shows its own error state on the
    poster). Nothing else on the page changes.

### Unchanged
11. The Content-Security-Policy in `vite.config.ts` is unchanged: `media-src` falls back to
    `default-src 'self'`, which allows this site's own video.
12. No new dependencies. No new script.

## Edge cases
- Browser without H.264 in MP4: every current browser plays it; a browser that can't shows the
  poster and its own error. No WebM fallback (it would double the bytes on the site).
- Reduced data / metered connections: `preload="none"` means only the poster loads.
- GitHub Pages serves MP4 with range requests, so seeking works; the service worker passes
  uncached requests straight to the network.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0003-demo-video/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | The demo files exist; the MP4 is under 2.5 MB and starts with an `ftyp` box; the poster is a JPEG | `demo.test.ts` › files |
| 2 | The captions are WebVTT with nine cues, in time order, inside 0–51 s | `demo.test.ts` › captions |
| 3 | `index.html` has `section#demo` after `#status` and before the "how" section | `demo.test.ts` › placement |
| 4 | The video has controls, `preload="none"`, poster, MP4 source and English captions track, and no `autoplay`, `muted` or `loop` | `demo.test.ts` › video element |
| 5 | The intro links to `#demo` | `demo.test.ts` › intro link |
| 6 | `precacheManifest` leaves out `.mp4` and `.webm` files and keeps the poster and captions | `demo.test.ts` › precache |
| 7 | The CSP still has `default-src 'self'` and `connect-src 'self'` and no `media-src` | `demo.test.ts` › CSP |

## Open questions
- **Which voice?** This uses the Natu-voice version. The generic-voice version
  (`blobsmash-demo-voiceover.mp4`) can be swapped in with the same encode if preferred.
- **Old wording in the video.** The recording shows the "PDFs" tile and "Merge 3 PDFs &
  download"; since 0002 the site says "Files" and "Combine N files & download", and it now
  takes images too. Re-record later with `demo-video/pipeline/record.mjs`? (Out of scope here.)
- **Precache exception.** Approving this spec accepts that the video file is the one runtime
  file not kept offline (AGENTS.md "Must keep working offline"). If you'd rather keep it
  offline too, drop spec item 9 and it adds 1.7 MB to every install.
