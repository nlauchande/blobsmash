# Intent: 0000-repo-init

Status: approved
<!-- The owner reviews this change, then sets Status: approved here and in spec.md. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-13

## Problem
blobsmash was built by coding agents in 8 PRs with no written intent or spec. From now on,
it adopts the [AI-native SDLC template](https://github.com/vibeops-central/ai-native-sdlc-template)
(not retroactively: PRs #1 to #8 are not back-filled). Until this change, the repo has no
human owner for its rules. Its rule files
(AGENTS.md, REVIEW.md, the gates) have nobody to approve changes to them, and the gates
are not enforced on `main`.

## Outcome
- A named human owns the repo. The intent names them, and `.github/CODEOWNERS` gives them
  the rule files and the acceptance tests.
- `AGENTS.md` has this project's own rules below the marker line.
- Branch protection on `main` requires the `gates` status check.
- `python scripts/gate.py test` passes this change's acceptance tests.

## Out of scope
- Product code. The first real change is 0001.
- Changes to the gates, other than running acceptance tests with a configurable command
  (vitest here).

## Constraints
- This folder stays in the repo as the record of who adopted the process, and when.
- blobsmash is TypeScript and tested with vitest, so acceptance tests are vitest files.
  `gate.py test` runs them through `acceptance_command` in `sdlc.toml`; the gate tooling
  itself stays Python (standard library), with its own pytest suite in `tests/sdlc/`.
- Left out of the template for now: `evals/` (no runner yet), the `greet` example (Python),
  `pyproject.toml`. The acceptance lock stays off.
