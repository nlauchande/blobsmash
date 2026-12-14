# Plan: 0006-task-list-home

1. Acceptance tests in `tests/acceptance/0006-task-list-home/` (rows 1 to 8).
2. `combine.html`: today's `index.html` with the back link, without the demo thumbnail, the
   overlay and the tool cards; still loads `src/main.ts` (whose `setUpDemo` returns early when
   there is no overlay).
3. `index.html`: task list (`nav.tasks`), intro with the demo thumbnail, overlay, how section;
   loads the new `src/home.ts` (demo overlay, service worker update bar, `oldKindLink`
   redirect, drops ignored).
4. `filter.html`: back link instead of the tool cards; title names the task.
5. `src/style.css`: `.tasks` and `.back` replace the `.tools` card styles.
6. `vite.config.ts` input `combine`; manifest `file_handlers` action `./combine.html`.
   Precache picks up `combine.html` automatically (`tools/pwa.ts`).
7. Earlier tests, as Natu approved in the spec (option A): 0002 › the first tile, 0003 ›
   placement, 0005 › tool cards (renamed "back links"; its unused `nav`/`link` helpers removed).
   Edits logged in `.sdlc/acceptance-edits.jsonl`.
8. `npm test`, `npm run build`, `python scripts/gate.py test`, Playwright check.
