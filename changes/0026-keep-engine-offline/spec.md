# Spec: 0026-keep-engine-offline

Status: draft
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0026-keep-engine-offline`) -> done -->

## Causes
Both were reproduced in Chromium on main (7e6b023): opening a CSV or JSON file offline gives "Filter rows needs to be
online once to load its query engine".

1. The query engine and its JSON and Parquet add-ons are left out of the list of files saved on the first visit, and are
   kept when first used. A new version has a new store, and `activate` in `src/sw.ts` deletes the old one with the
   engine in it.
2. The engine is kept when a request for it passes through the service worker. On a first visit the page isn't
   connected to the service worker until the whole site is saved, so an earlier request goes past it.

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | New version | Copy the engine files from the old store to the new one before deleting the old | No download. Their addresses carry a hash or DuckDB's version, so the same address is the same file |
| D2 | Which files to copy | Only those the new version still uses, from a list made at build time | Old engines don't pile up |
| D3 | Early first use | The page tells the service worker which engine files it used, once it is ready | The same way optional tools are kept today. It also works after a forced reload |

## Behaviour
1. When a new version takes over, every engine file already kept and still used by the site stays kept.
2. When an engine file is used before the page is connected to the service worker, it is kept once the
   service worker is ready.
3. Someone who never opened a file still downloads no engine.

## Edge cases
- The engine itself changed in the new version: the old one is dropped, and the person needs to be online once, as today.
- The copy fails, for example because storage is full: the new version still takes over, as today.
- The page is closed before the site is saved: the engine isn't kept, as today. The next file opened online keeps it.
- A message naming any file that isn't one of the site's engine files is ignored.
- People on today's version keep their engine in the first update that has this change, because the new service
  worker does the copying.

## Acceptance tests
They run `src/sw.ts` itself with stand-ins for the browser's storage and network.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given an engine kept by the old version, when a new version takes over, then it is still kept, nothing was downloaded for it, and the old store is gone | `keep.test.ts` 1 |
| 2 | Given the new version uses another engine, then the old one isn't carried over | `keep.test.ts` 2 |
| 3 | Given copying fails, then the new version still takes over and the old store is gone | `keep.test.ts` 3 |
| 4 | Given a page not connected yet that used the engine, when the service worker is ready, then the engine opens offline | `keep.test.ts` 4 |
| 5 | Given a page that is connected, or a file that isn't an engine file, then nothing more is downloaded | `keep.test.ts` 5 |
| 6 | Given a build, then its engine files are listed, and still left out of the first visit's download | `keep.test.ts` 6 |

`changes/0026-keep-engine-offline/check.cjs` does both cases on the built site in Chromium, with a CSV and a JSON file.

## Open questions
- The browser report of change 0013 still lists bug 4, and bug 3, which change 0017 already fixed. Its list
  of known breaks needs a new run in all five browsers. Recommended: do that separately.
