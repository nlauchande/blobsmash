# Intent: 0001-template-sync

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-13

## Problem
blobsmash's process tooling was copied from the AI-native SDLC template by hand and shares no
git history with it, so template updates can't come in as a merge. The template's main
(`e0d59b9`, PR 15) added a language setting: the gate reads the runner's report and fails
unless every acceptance test ran and passed. blobsmash's own `acceptance_command` only trusts
Vitest's exit code.

## Outcome
- blobsmash's tooling matches the template's main, copied by hand: `scripts/gate.py`
  unchanged, `language = "typescript"` in `sdlc.toml`, CI, REVIEW.md, AGENTS.md (above the
  marker), docs/sdlc.md and the gate's own tests.
- `python scripts/gate.py test` runs the approved acceptance tests and passes; `npm test` still
  skips them.

## Out of scope
- Product code, blobsmash's own project rules, and the template repo itself.
- The template's `evals/`, `docs/examples/` and `pyproject.toml` (still not adopted).

## Constraints
- A chore: it copies template tooling and adds no blobsmash feature, so it has one acceptance
  test, not one per file (see spec.md).
- The built page's Content-Security-Policy in `vite.config.ts` does not change.
