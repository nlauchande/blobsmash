# Plan: 0020-look-and-home

Built on top of 0019, as both change the styles of Find rows, and of 0011's home page row (PR 33).

1. `src/fonts/` (new): the Gabarito file and its licence. `src/style.css`: `@font-face`, the light colours,
   headings. Theme colours in the five pages and the manifest.
2. `index.html`, `src/style.css`: the four panels with pictures, the line about dropping, the privacy section.
3. `src/fits.ts` (new): `tasksFor`, free of page code. `src/home.ts` can't import the tools (0006), so the
   list of data files is repeated here, and a unit test keeps it equal to the tools' own list.
4. `src/handover.ts` (new) and `src/sw.ts`: hold files for a tool, and take them once. The home page waits for
   the worker's answer before it opens the tool, and the tool takes them on load.
5. `src/home.ts`: the drop. `src/filter/main.ts`, `src/match/main.ts`, `src/learn/main.ts`,
   `src/main.ts`: take the files.
6. `src/match/match.css`: the edge of the overlap. `README.md` and the note in `src/sw.ts`: say that the
   worker passes dropped files on.
7. `changes/0020-look-and-home/check.cjs` (rows 6 to 11).
8. Checks: acceptance tests, `npm test`, `npm run build`, `gate.py`, `check.cjs`, and 0017's to 0019's.

## Risks
- A browser may stop an idle worker and lose the files. They are handed over only when a task is chosen, so
  they wait about as long as one page takes to load. If they are lost, the tool asks for them again.
