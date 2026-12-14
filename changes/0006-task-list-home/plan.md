# Plan: 0006-task-list-home

Written after the intent and spec are approved. Expected steps:

1. Acceptance tests in `tests/acceptance/0006-task-list-home/` (rows 1 to 8), failing.
2. `combine.html`: move the Combine markup out of `index.html`; point it at `src/main.ts`.
3. `index.html`: task list, intro, demo overlay, how section; new `src/home.ts` (demo overlay,
   service worker, old-link redirect via `oldKindLink`).
4. `filter.html`: back link instead of tool cards. Styles for `.tasks` and `.back` in `src/style.css`.
5. `vite.config.ts` input, precache, manifest `file_handlers`.
6. Earlier tests, as Natu decides in the spec.
7. `npm test`, `npm run build`, `python scripts/gate.py test`, Playwright check; PR.
