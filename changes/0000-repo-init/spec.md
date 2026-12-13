# Spec: 0000-repo-init

Status: approved
Risk: higher
<!-- draft -> approved: the owner sets this here AND in intent.md, in the setup pull request. -->
<!-- Risk: higher, because this change sets who owns the agent's rules. -->

## Behaviour
1. The owner writes their GitHub handle and the date in `intent.md`.
2. In `.github/CODEOWNERS`, the owner replaces `@YOUR-HANDLE` with their handle or team, and
   removes the `#` at the start of each owner line.
3. The owner adds at least one project rule below the marker line in `AGENTS.md`.
4. The owner sets branch protection on `main` to require the `gates` status check.
5. The owner sets `Status: approved` in `intent.md` and `spec.md`, and opens one pull request
   with all of this. The PR check passes because this change folder is in the PR.

## Edge cases
- The owner is a team (`@org/team`). CODEOWNERS accepts it. The intent still names one
  human, because a person is accountable.
- Branch protection can't be checked from a test without GitHub access. The reviewer
  checks it, using the PR's checklist.
- blobsmash is solo, so Code Owner review is not required in branch protection; only the
  `gates` check is.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0000-repo-init/repo-init.test.ts` (vitest).

| # | Given / when / then | Test |
|---|---|---|
| 1 | The intent names a human owner, not the empty placeholder | `test_intent_names_owner` |
| 2 | CODEOWNERS has no `@YOUR-HANDLE`, and has active owner lines for `/AGENTS.md`, `/tests/acceptance/` and `/scripts/gate.py` | `test_codeowners_filled` |
| 3 | `AGENTS.md` has at least one non-empty line below the marker line | `test_agents_has_project_rules` |

## Open questions
- **Small UI changes.** Under this process, a small UI tweak (like the footer icons in #5 to
  #7) is a routine change and needs the full loop. A lighter "small UI change" class would
  differ from the template. Not added; the owner decides.
