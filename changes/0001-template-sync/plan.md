# Plan: 0001-template-sync

Keep this true. If the work drifts from the plan, update it in the same commit.

## Steps
1. Copy `scripts/gate.py` and `tests/sdlc/test_language_agnostic.py` from the template's main
   (`e0d59b9`). In the test, copy `pyproject.toml` only if present and leave out
   `test_typescript_example_ships` (no `docs/examples/` here). Delete
   `tests/sdlc/test_acceptance_command.py`.
2. `sdlc.toml`: `language = "typescript"` in place of `acceptance_command`.
3. Move the Vitest exclude from `vite.config.ts` to `npm test` (`package.json`). Delete
   `vitest.acceptance.config.ts`; its CODEOWNERS line becomes `/vite.config.ts`.
4. `.github/workflows/sdlc-gates.yml`: the template's language step and TypeScript-only Node
   setup, keeping blobsmash's hardening.
5. `REVIEW.md`, `AGENTS.md` (above the marker), `docs/sdlc.md`: the template's language and
   runner-config text; blobsmash's notes updated. `.gitignore`: add `.venv/`.
6. Run `npm ci`, `python scripts/gate.py check`, `python scripts/gate.py test`, `npm test`,
   `npm run build` and `python -m pytest -q tests/sdlc`. All must pass.
7. **Owner, in review:** set `Status: approved` in `intent.md` and `spec.md`.

## Files touched
- `changes/0001-template-sync/`, `tests/acceptance/0001-template-sync/`
- `scripts/gate.py`, `sdlc.toml`, `tests/sdlc/`
- `vite.config.ts`, `package.json`, `vitest.acceptance.config.ts` (deleted), `.gitignore`
- `.github/CODEOWNERS`, `.github/workflows/sdlc-gates.yml`
- `REVIEW.md`, `AGENTS.md`, `docs/sdlc.md`

## Risks
- Acceptance tests stop running: `gate.py test` fails if any approved test file didn't run.
- The copy drifts from the template: the reviewer compares the sha256 of `scripts/gate.py`.
