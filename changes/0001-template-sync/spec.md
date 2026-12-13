# Spec: 0001-template-sync

Status: draft
Risk: higher
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0001-template-sync`) -> done -->
<!-- Risk: higher, because this change replaces the gate tooling and edits the agent's rules. -->

## Behaviour
1. `scripts/gate.py` is replaced by the template's at main `e0d59b9` (PR 15). It reads
   `language` from `sdlc.toml`, and `python scripts/gate.py language` prints `typescript`.
2. `sdlc.toml` sets `language = "typescript"`. The `acceptance_command` setting is removed.
3. `python scripts/gate.py test` runs the acceptance tests of approved changes with
   `npx --no-install vitest run --dir=tests/acceptance`, using blobsmash's `vite.config.ts`.
   It fails unless every test file of every approved change ran and every test passed.
4. `npm test` runs `vitest run --exclude 'tests/acceptance/**'`, so the app's unit tests run
   and draft acceptance tests stay out. `vite.config.ts` no longer excludes
   `tests/acceptance/`, so the gate's run finds them. `vitest.acceptance.config.ts` is
   deleted, and `.github/CODEOWNERS` gives `/vite.config.ts` to @nlauchande in its place.
5. `.github/workflows/sdlc-gates.yml` reads the language with `gate.py language`, and sets up
   Node 22 and runs `npm ci` only when it is `typescript`. It keeps blobsmash's read-only
   `permissions`, its push-to-main trigger, its action versions and its npm cache, and still
   runs `python -m pytest -q tests/sdlc` for the gate's own tests.
6. `REVIEW.md` gets the template's runner-config check. `AGENTS.md` (above the marker line)
   gets the template's paragraph on `language`. `docs/sdlc.md` gets the template's gate rows
   and its "Languages" section, without "Try it" and the examples, which blobsmash doesn't
   ship. Blobsmash's project rules, README and "How blobsmash adopted it" stay, updated where
   they named `acceptance_command` or `vitest.acceptance.config.ts`.
7. `tests/sdlc/test_language_agnostic.py` is added from the template, and
   `tests/sdlc/test_acceptance_command.py` is deleted. `.gitignore` adds `.venv/`.

## Edge cases
- **Gate identity with the template** isn't an acceptance test, because the next sync would
  then have to edit an approved test. The reviewer checks it: `sha256sum scripts/gate.py`
  is `a932b80b19f9f92b2ba998442b3a21784beff843008de424918797bb5c25f443`, the template's at
  `e0d59b9`.
- **The template's language tests** copy `pyproject.toml` into a temp repo, and two of them
  check the template's own example and docs. In blobsmash the fixture copies
  `pyproject.toml` only if it exists, and `test_typescript_example_ships` is left out because
  blobsmash doesn't ship the example. `test_docs_name_languages` stays, because blobsmash's
  docs get the Languages section. The same fixture fix is proposed for the template.
- **This PR changes runner config** (`vite.config.ts`, `package.json`), so `pr-check` warns on
  it. That is expected; the reviewer checks that acceptance tests still run (CI's
  `gate.py test` output names both approved changes once this one is approved).
- **pdf.js assets.** The gate's Vitest run loads `vite.config.ts` with its plugins, as the
  old acceptance config did, so nothing about test start-up changes.
- **`changes/0000-repo-init/`** still names `acceptance_command` as how it ran. It stays as
  written, as the record of adoption.

## Why these tests
These tests check process tooling, not Blobsmash features. They exist only because
Blobsmash was ported from the template by hand and shares no git history with it, so a sync
can't come in as a merge and the template's own tests don't cover Blobsmash's copy. The one
with lasting value is test 3, which checks that the gate's Vitest run can see the acceptance
tests while `npm test` still skips them: that is Blobsmash's own config. If Blobsmash is ever
re-based on the template, most of the others can be dropped.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0001-template-sync/template-sync.test.ts` (vitest).

| # | Given / when / then | Test |
|---|---|---|
| 1 | `python3 scripts/gate.py language` prints `typescript` | `test_language_is_typescript` |
| 2 | `sdlc.toml` has no `acceptance_command`, and `vitest.acceptance.config.ts` is gone | `test_acceptance_command_removed` |
| 3 | The `npm test` script excludes `tests/acceptance/`, and `vite.config.ts` doesn't | `test_npm_test_skips_acceptance_gate_does_not` |
| 4 | CI reads the language, sets up Node and `npm ci` only for TypeScript, and keeps read-only permissions | `test_ci_language_step_and_hardening` |
| 5 | `REVIEW.md` has the runner-config check, `AGENTS.md` names `language`, `docs/sdlc.md` has "## Languages" | `test_docs_describe_languages` |
| 6 | `tests/sdlc/test_language_agnostic.py` exists and `tests/sdlc/test_acceptance_command.py` doesn't | `test_gate_tests_synced` |
| 7 | CODEOWNERS gives `/vite.config.ts` an owner and no longer names `vitest.acceptance.config.ts` | `test_codeowners_owns_vite_config` |
| 8 | The built page's CSP still has `connect-src 'self'` | `test_csp_unchanged` |

## Open questions
- **Vitest `--exclude` flag.** I expect `vitest run --exclude` to work in blobsmash's Vitest 5;
  it's confirmed in the build, and if it doesn't, the plan comes back to you before any
  other route.
- **CODEOWNERS for `package.json`.** It now holds the test script that keeps drafts out.
  Not added; your call.
- **Fixes for the template, not made here:** blobsmash's CI hardening (read-only
  permissions, push-to-main trigger, newer action versions, npm cache) and the language-test
  fixture fix. Listed in the PR for a template change first.
