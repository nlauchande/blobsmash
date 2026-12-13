# Intent: 0001-template-sync

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-13

## Problem
blobsmash's process tooling was ported by hand from the AI-native SDLC template and shares no
git history with it. The template's main has since added a language setting (PR 15): the gate
reads the runner's report and fails unless every acceptance test file ran and every test
passed, pr-check warns when a PR changes test-runner config, and CI sets up Node only for
TypeScript repos. blobsmash still runs acceptance tests through its own `acceptance_command`,
which trusts vitest's exit code, so a config change could stop acceptance tests from running
without anyone noticing. This is the first manual pull of template updates into a derived repo
(template issue 12).

## Outcome
- `scripts/gate.py` matches the template's main, byte for byte.
- `sdlc.toml` sets `language = "typescript"`; `acceptance_command` is gone.
- `python scripts/gate.py test` runs the approved acceptance tests (0000-repo-init) through the
  template's Vitest path and passes, and fails if any of their files or tests did not run.
- `npm test` still leaves `tests/acceptance/` out, and still passes. The exclude moves from
  `vite.config.ts` into the `npm test` script, so the gate's Vitest run sees the acceptance
  tests with no blobsmash-only option. `vitest.acceptance.config.ts` is removed, and its
  CODEOWNERS line moves to `/vite.config.ts`.
- CI (`sdlc-gates.yml`) gets the language step and sets up Node and `npm ci` only for
  TypeScript, keeping blobsmash's own hardening (read-only permissions, push-to-main trigger,
  current action versions, npm cache).
- REVIEW.md, the process part of AGENTS.md and docs/sdlc.md describe the language setting and
  the runner-config warning, as the template's do.
- The template's gate tests for languages run in `tests/sdlc/` and pass, adapted where they
  expect files blobsmash doesn't have (`pyproject.toml`, `docs/examples/greet-ts`).
  `test_acceptance_command.py` is removed with the feature it tested.

## Out of scope
- Product code, and blobsmash's own rules in AGENTS.md (below the marker line).
- The template's `evals/`, `docs/examples/`, `pyproject.toml` and `test_template.py`: still not
  adopted.
- Changes to the template repo. Fixes blobsmash needs in the template are listed in the PR.
- Automating future syncs (template issue 12).

## Constraints
- Changes the gate tooling and the agent's rules, so `Risk: higher`.
- The approved acceptance tests in `tests/acceptance/0000-repo-init/` are not edited.
- `changes/0000-repo-init/` stays as written, as the record of adoption.
- The gate (`scripts/gate.py`) is not changed for blobsmash; differences are handled in
  blobsmash's own config.
- The built page's Content-Security-Policy in `vite.config.ts` does not change.
