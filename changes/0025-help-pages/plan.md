# Plan: 0025-help-pages

Keep this true. If the work drifts from the plan, update it in the same commit. Starts once the spec is approved
and PR 38 (the guides) is merged.

## Steps
1. `tools/help.ts`: guides to pages, link checks, and the Vite plugin. Rows 1 to 4.
2. Page layout and styles, with the list of guides.
3. Help links in the six pages. Row 5.
4. The recording script, from the sample clip's, and the seven clips. Row 6.
5. `check.cjs`. Rows 7 to 10.

## Files touched
- `tools/help.ts`, `vite.config.ts`, `package.json` (`marked`, build only)
- `index.html`, `combine.html`, `filter.html`, `match.html`, `learn.html`, `odd.html`, `src/style.css`
- `public/help/`, `changes/0025-help-pages/`, `README.md`

## Risks
- The guides and the tools drift apart. Row 7 compares them.
- Clips show an old look after a redesign. The script records them again.
