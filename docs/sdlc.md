# How we build with coding agents

This repo follows Anthropic's AI-native SDLC playbook, from the
[AI-native SDLC template](https://github.com/vibeops-central/ai-native-sdlc-template).
Part of [VibeOps](https://vibeopscentral.ai/). The rules agents follow are in
[`AGENTS.md`](../AGENTS.md).

Writing code is no longer the slow part. Checking it is. This template keeps the checking
honest: every change is a short trail of files a human can review, and the gates that matter
are enforced, not left to a prompt.

## The loop

```
intent.md → spec.md + acceptance tests → (human approves) → plan.md → build → review
```

| Step | File | Who |
|---|---|---|
| Intent | `changes/NNNN-slug/intent.md` | Human writes or confirms |
| Spec | `changes/NNNN-slug/spec.md` + `tests/acceptance/NNNN-slug/` | Agent drafts, **human approves** |
| Lock (only if turned on) | `changes/NNNN-slug/acceptance.lock` | **Human only** |
| Plan | `changes/NNNN-slug/plan.md` | Agent, kept in sync with the diff |
| Build | your code | Agent |
| Review | the PR, against `REVIEW.md` | Another agent, then a named human |

## Two modes: the playbook, and a VibeOps experiment

**By default, this template follows Anthropic's
[AI-native SDLC playbook](https://claude.com/blog/the-ai-native-sdlc-playbook) as written.**
A human approves the spec. Reviewers check that the agent did not change approved
acceptance tests. CI warns when a PR edits them, and the Claude Code hook logs every such
edit to `.sdlc/acceptance-edits.jsonl`. That log is committed with each PR, so the reviewer
sees it in the diff and you build up a record of how often it happens.

**The acceptance-test lock is a VibeOps experiment on top.** It is not part of the
playbook. It comes from one finding in the SWE-CoWork paper (arXiv 2611.20218): agents told
not to touch the tests changed them anyway in 15 of 94 tasks. With the lock on, approved
acceptance tests are pinned by hash. The agent cannot edit them, and CI fails if they
change.

To turn the lock on, set `acceptance_lock = true` in `sdlc.toml`. That file is a rule
file, so the switch itself goes through the full loop.

## What is enforced, and what is advice

| Rule | How |
|---|---|
| A PR is docs-only, or includes an approved change (also locked, if the lock is on) | CI: `gate.py pr-check` |
| Every change has an intent and a spec with a status | CI: `gate.py check` |
| An approved spec has a plan and acceptance tests | CI: `gate.py check` |
| Edits to approved acceptance tests are visible | Lock off: CI warning + hook log. Lock on: CI fails |
| The agent can't edit approved tests or the lock, or run the lock | Lock on only: Claude Code hook (`.claude/hooks/`) |
| Approved acceptance tests pass | CI: `gate.py test` |
| Plan matches the diff, scope, evidence of "done", risk class | Review, against `REVIEW.md` |

The hook covers Claude Code's file tools and obvious shell commands; it is a guardrail, not
a sandbox. CI is the gate that counts.

Docs-only changes skip the change folder but still need a reviewed PR. See "Change
classes" in `AGENTS.md`.

## Start a change

1. Choose a short name for the change. Use lowercase letters, numbers and hyphens. For
   example: `export-csv`.
2. Run this command:
   ```bash
   python scripts/gate.py new export-csv
   ```
   The command makes `changes/0002-export-csv/` and `tests/acceptance/0002-export-csv/`.
3. Write the intent in `intent.md`.

In Claude Code, you can use this command instead:

```
/new-change export-csv let users download their invoices as CSV
```

The agent makes the change and writes a draft intent. Then it stops for your review.

## How blobsmash adopted it

blobsmash adopted this process in change `0000-repo-init`, from then on: PRs #1 to #8
were merged before it and are not back-filled. Differences from the template:

- **Acceptance tests are vitest files**, `tests/acceptance/NNNN-slug/*.test.ts`.
  `gate.py test` runs them with `acceptance_command` from `sdlc.toml` and
  `vitest.acceptance.config.ts`. `npm test` skips them, because a draft change's tests are
  expected to fail.
- **Not adopted yet:** `evals/` (no runner), the `greet` example, `pyproject.toml`.
- **Solo repo:** branch protection requires the `gates` check, not a Code Owner review.

## Files

```
AGENTS.md / CLAUDE.md      rules every agent follows (CLAUDE.md imports AGENTS.md)
REVIEW.md                  the review policy
sdlc.toml                  settings: acceptance_lock (off), acceptance_command (vitest)
vitest.acceptance.config.ts  vitest config for acceptance tests
.sdlc/acceptance-edits.jsonl  log of agent edits to approved tests (made by the hook; committed, append-only)
changes/                   one folder per change: intent, spec, plan (and lock, if on);
                           0000-repo-init is the adoption
docs/templates/            templates used by `gate.py new`
tests/acceptance/          acceptance tests, one folder per change
tests/sdlc/                tests for the gate tooling itself (pytest)
tests/*.test.ts            the app's unit tests (vitest, `npm test`)
scripts/gate.py            the gates (standard library only)
.claude/                   hook and slash command for Claude Code
.github/                   CI, CODEOWNERS, PR template
```

## Not covered yet

- **Evals.** The template's `evals/` format is not adopted yet, because it has no runner.
- **Measurement** (lead time, rework, review minutes) is not collected yet.

