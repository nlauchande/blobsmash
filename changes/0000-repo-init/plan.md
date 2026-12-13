# Plan: 0000-repo-init

One pull request that adds the template's process to blobsmash, from now on.

1. Copy from the template: `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, `sdlc.toml`, `.claude/`,
   `.github/CODEOWNERS`, `.github/pull_request_template.md`, `docs/sdlc.md`,
   `docs/templates/`, `scripts/gate.py`, and the gate-tooling tests in `tests/sdlc/`
   (not `test_template.py`, which tests the template's own example).
2. `scripts/gate.py`: `test` runs the command in `sdlc.toml`'s `acceptance_command`, with
   pytest as the default. `sdlc.toml` sets it to vitest with `vitest.acceptance.config.ts`.
   New test in `tests/sdlc/test_acceptance_command.py`.
3. `vite.config.ts`: `npm test` skips `tests/acceptance/`.
4. `.github/workflows/sdlc-gates.yml`: the `gates` job, with Node for vitest.
5. `changes/0000-repo-init/intent.md`: handle and date. `.github/CODEOWNERS`: owner lines.
6. `AGENTS.md`: blobsmash's rules below the marker line.
7. `tests/acceptance/0000-repo-init/repo-init.test.ts`: the template's three tests, in vitest.
8. `README.md` and `docs/sdlc.md`: "How we work" and blobsmash's commands.
9. **Owner, in review:** set `Status: approved` in `intent.md` and `spec.md`.
10. **Owner, after merge:** require the `gates` status check on `main`.
11. Run `python scripts/gate.py check`, `python scripts/gate.py test`, `npm test`,
    `npm run build` and `python -m pytest tests/sdlc`. All must pass.

## Files
- `changes/0000-repo-init/`, `tests/acceptance/0000-repo-init/`
- `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, `sdlc.toml`, `.claude/`, `.github/`, `scripts/`,
  `docs/`, `tests/sdlc/`
- `vite.config.ts`, `vitest.acceptance.config.ts`, `tsconfig.json`, `.gitignore`, `README.md`
