# Spec: 0001-template-sync

Status: approved
Risk: higher
<!-- draft -> approved (a human sets this here AND in intent.md) -> done -->
<!-- Risk: higher, because this change replaces the gate tooling and edits the agent's rules. -->

## Behaviour
1. `scripts/gate.py` is the template's at `e0d59b9`, unchanged (sha256
   `a932b80b19f9f92b2ba998442b3a21784beff843008de424918797bb5c25f443`).
2. `sdlc.toml` sets `language = "typescript"`; `acceptance_command` and
   `vitest.acceptance.config.ts` are gone.
3. `npm test` skips `tests/acceptance/` with `--exclude` in `package.json`. `vite.config.ts`
   doesn't exclude them, so `gate.py test` runs the approved ones with it.
4. CI reads the language and sets up Node and `npm ci` only for TypeScript, keeping
   blobsmash's read-only permissions, push-to-main trigger and npm cache.

## Edge cases
- Copying the template is checked in review (the diff, and the sha256 above), not by tests,
  so the next sync doesn't have to edit an approved test.
- This PR changes runner config (`package.json`, `vite.config.ts`), so `pr-check` warns. The
  reviewer checks `gate.py test` output names both approved changes.

## Why only one test
These would be tests of the template's tooling, not of blobsmash features. The one with
lasting value checks blobsmash's own config: that the gate can see the acceptance tests while
`npm test` skips them. If blobsmash is ever re-based on the template, it can stay.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0001-template-sync/acceptance-runs.test.ts` (vitest).

| # | Given / when / then | Test |
|---|---|---|
| 1 | The `npm test` script excludes `tests/acceptance/`, and `vite.config.ts` doesn't | `test_npm_test_skips_acceptance_gate_does_not` |

## Open questions
- **Keep the moved exclude?** The gate also runs the acceptance tests with the old
  `vite.config.ts` exclude, because Vitest reads it relative to `--dir`. Moving it into
  `npm test` doesn't depend on that. The owner decides; if it goes back, test 1 changes
  before approval.
