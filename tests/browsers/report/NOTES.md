**In short.** Filter, Match and Combine all work in current Firefox and in current WebKit, Safari's
engine: every file type, every goal, every download, 1,000,000 rows, offline. The breaks are at the
edges. PDF previews are missing in browsers older than about a year. Firefox has one cosmetic slip
after a reload. Two offline gaps turned up in the first minutes of a first visit, in every browser,
Chromium too.

**This isn't Safari.** Playwright's WebKit is Safari's engine built for Linux, without Apple's
media, HEIC, memory limits or download screens. Its Firefox is a patched Firefox. A pass here means that the
engine runs the site correctly; it doesn't mean that an iPhone does. See the list of checks by hand at the end.

<!-- tables go here -->

## Limits of Playwright's builds

These are gaps in the test builds, not in blobsmash.

- **WebKit 18.0 and 18.4 for Linux lack `FileSystemSyncAccessHandle`.** DuckDB's worker names it, so
  opening a CSV or JSON file in Filter failed there with "Can't find variable: FileSystemSyncAccessHandle".
  MDN says Safari has had it since 15.2, and the current WebKit build has it. For the older WebKit column the
  test server puts an empty stand-in at the top of DuckDB's worker, so the rest could be
  tested. If anyone does report that message from a real Safari, this is where to start.
- **WebKit 18.0 and 18.4 for Linux lose the Cache API when the profile is on disk.** A bare page that writes one entry reads back
  nothing, in the same session and after a restart, while IndexedDB and localStorage last. So "quit the browser, start again offline"
  can't be tested there. It works in WebKit 26.6, and going offline without quitting works in both. Worth doing by hand (6 below).
- **HEIC.** None of these builds can decode it, so only the "this browser can't open HEIC photos" path
  was tested. Turning a HEIC photo into a page is untested.
- **Phone size is only a window 390 pixels wide.** No touch, no on-screen keyboard, no toolbars that come and go.
- **Drops are made in the page** with real files in a `DataTransfer`, not dragged from a desktop.
- **Selects, checkboxes and the file picker** are drawn by Linux here and look different on a Mac.
- **Memory.** WebAssembly could reserve about 4 GB in each build. An iPhone gives a tab far less, and no Linux build can show how much.
- **The control isn't quite Playwright's own.** This machine has its own Chromium build; the version in the table is the one that ran.

## Mistakes in the checks, found and fixed

Listed so nobody finds them again and takes them for bugs.

- In Chromium, a download named with accents was called "download". The machine had no UTF-8 locale; `run.mjs` now sets one.
- Holding back all 169 character maps to imitate a slow line used up Firefox's and WebKit's connections, so
  nothing else loaded. The check holds back one file.
- `setOffline` in WebKit also cuts off what the service worker would answer, which hid the "Opening…" hang. The checks
  stop the server instead.
- Older Playwright's own `reload()` makes Firefox forget the form, which hid bug 2 in Firefox 128. The check uses the page's reload.
- Older Playwright's `waitForFunction` needs `eval`, which the site's CSP blocks, as it should. The checks poll another way.
- Dragging a PDF did nothing in WebKit 18.0, three runs in three. The handle was below the 720-pixel window, so the mouse never
  touched it; a probe showed the press landing on the page itself. The check now uses a taller window.
- Runs side by side rewrote each other's test files. A browser may refuse a chosen file that was replaced since: a probe got the
  same `NotFoundError` in WebKit 26.6 (1 try in 3) and `NotReadableError` in Chromium (3 in 3). Two WebKit checks failed that way
  until the files were made only once.
- Shares of dark pixels expected in thumbnails, and "5.0" where the workbook rightly holds the number 5.

## How the fixes were tried

`src/` is unchanged in this branch. A scratch copy of the site with all four suggested fixes was built, and the checks for the
known breaks were run against it with `CHECKS_DIST`. Each turned red with 'Known break "…" no longer happens': bugs 2, 3 and 4 in
Firefox 155.0, bug 1 in WebKit 18.0. Bugs 1, 3 and 4 were also tried in other browsers, as each entry says.

## Ten million rows, once

Not part of the suite, because it needs the whole machine. Filter opened 10,000,000 rows of Parquet (88 MB) and of CSV
(374 MB), two conditions gave the right 10,308 rows, and the CSV download had them all, in Chromium, Firefox and WebKit. One run each.

| | Parquet opened in | CSV opened in |
|---|---|---|
| Chromium | 1.8 s | 5.0 s |
| Firefox 155.0 | 1.7 s | 7.6 s |
| WebKit 26.6 | 3.0 s | 6.4 s |

## Worth knowing

- Firefox warns in its console that DuckDB's engine uses the old form of WebAssembly exceptions, which is "deprecated and
  should no longer be used". It works today; a later DuckDB build will be needed one day.
- The PDF check's dates come from MDN's compatibility data, version 8.1.14 (December 2026).

## To try by hand on a Mac and an iPhone

About twenty minutes. The first four matter most.

1. **iPhone, Combine: a HEIC photo.** Add a photo straight from the library with a PDF. The page should appear, the right way up.
2. **iPhone, Filter: the download.** Download a CSV, wait 15 seconds before tapping Download in Safari's question, then open it from
   Files. The site lets go of the file after 10 seconds (src/filter/main.ts:329, src/match/main.ts:565), so a slow tap may fail. This is a suspicion, not a finding.
3. **iPhone, Filter: a big file.** Try 100 MB, then 300 MB. See if the page reloads itself, which is how Safari says it ran out of memory.
4. **iPhone, file picker.** Can you pick .parquet, .jsonl and .tsv files, or are they greyed out?
5. **Safari on an older system** (iOS 18, or macOS 15 without updates): thumbnails in Combine should be missing (bug 1), and everything else should work.
6. **iPhone, offline.** Open Filter, open a file, turn on flight mode, close Safari, come back. Also from the Home Screen.
7. **iPhone, Combine: reorder** by dragging the grip with a finger, with enough files to scroll.
8. **iPhone, typing.** Tap a value box in Filter: does the page zoom in or the keyboard cover the count?
9. **Mac Safari: drag files** from Finder onto each page, and two at once onto Match.
10. **Mac Safari: Tab key.** Safari skips links and buttons unless Settings > Advanced > "Press Tab to highlight each item" is on. Check the order feels right with it on.
11. **Mac Safari: the demo video** plays with sound and captions, and seeking works.
12. **Mac Safari: a private window.** Open a Parquet file in Filter.
