# Browser checks

Runs Filter, Match and Combine, and the pages around them, in Playwright's Chromium, Firefox and WebKit
against the built site, and writes [report/REPORT.md](report/REPORT.md) and `report/results.json`.

```bash
npm ci                       # in the repo's root: the site and its libraries
cd tests/browsers
npm ci                       # Playwright, only for this folder
node run.mjs --install       # get the browsers, build the site if needed, run everything, write the report
```

After the first time, `node run.mjs` is enough. Everything three times over in five browsers takes
well over an hour, by a rough count, on four cores. For a quick look while working:

```bash
node run.mjs --columns=webkit --only=filter --repeat=1 --no-report
```

| Option | What it does |
|---|---|
| `--install` | Downloads the browsers first, with the system libraries they need (asks for root on Linux) |
| `--build` | Builds the site again; otherwise an existing `dist/` is used |
| `--columns=` | Some of `chromium,firefox,webkit,firefox-128,webkit-18` |
| `--only=` | Some of `filter,match,combine,pages,offline,platform` |
| `--repeat=` | Times to run each check (3) |
| `--pass=` | Adds the runs to earlier ones instead of replacing them, so three passes of one repeat can be spread out |
| `--known` | Only the checks behind the known breaks |
| `--report-only` / `--no-report` | Only rebuild the report from the last runs / leave the report alone |

It exits with an error if any check is not as expected.

## Known breaks

`lib/known.mjs` lists breaks that are understood but not fixed yet. Their checks must fail, with the
error written there. When a fix lands the run turns red and says "no longer happens": take the entry
out and run again.

## What to know

- **This isn't Safari.** Playwright's WebKit is Safari's engine built for Linux. The report lists what it
  can't show and what to try by hand.
- The two older columns use Playwright 1.46.1, the oldest release that runs on Ubuntu 24.04 with a
  WebKit people may still have. Its builds may not run on other systems.
- Browsers are taken from `PLAYWRIGHT_BROWSERS_PATH` when the right build is there, else from
  `.browsers/` here. `CHECKS_DIST` points at another build of the site, such as one with a fix to try.
  `CHECKS_PORT` changes the port (5213).
- Files end in `.checks.mjs`, so the repo's `npm test` and `tsc` leave them alone.
- `lib/data.mjs` writes the test files and works out the right answers. `lib/read.mjs` reads the
  downloads back without the site's own code. `fixtures/two-tone.heic` was made with pillow-heif 1.9.0.
