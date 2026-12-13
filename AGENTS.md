# AGENTS.md

Rules for any coding agent working in this repo (Claude Code, Codex, Cursor and friends).
The human who approves a change is accountable for it, so these rules exist to make their
judgment cheap and well-informed, not to route around it.

## The loop

Every change goes through five steps, as files in `changes/<NNNN-slug>/`:

1. **Intent** (`intent.md`): the problem, who it is for, and what "done" means. Written or
   confirmed by a human. Never start without one.
2. **Spec** (`spec.md`): behaviour, edge cases, and the acceptance tests in
   `tests/acceptance/<NNNN-slug>/`. You may draft both. **Stop here** and ask a human to
   review. The human sets `Status: approved` in **both** `intent.md` and `spec.md` (and, if
   the acceptance lock is on, runs `python scripts/gate.py lock <change>`). An approved
   intent must name its human owner (`Owner (human): @handle`).
3. **Plan** (`plan.md`): the files you will touch and the order, small steps. Keep it true:
   if the work drifts from the plan, update the plan in the same commit.
4. **Build**: make the acceptance tests pass. Add any other tests you like.
5. **Review**: open a PR using the template. Another reviewer (a second agent, then a
   named human) checks it against `REVIEW.md`. You cannot approve your own work.

Start a change with `python scripts/gate.py new <slug>`.

## Change classes

Anthropic's playbook leaves "what counts as higher risk" to each team. This repo uses three
classes. CI checks the first two (`gate.py pr-check`); reviewers check the third.

| Class | What it is | What it needs | Who approves |
|---|---|---|---|
| **Docs-only** | Only `.md`/`.txt` files, `docs/`, `LICENSE` | A PR, reviewed against REVIEW.md. No change folder. | The engineer |
| **Routine** | Any other change | The full loop above | The engineer |
| **Higher risk** | Auth, payments, personal data, money movement, the gate tooling, the agent's rules | The full loop, with `Risk: higher` in the spec | A tech lead or second human |

**These are never docs:** `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, `sdlc.toml`, `.claude/`,
`.github/`, `scripts/`, `docs/templates/`, `evals/`. They change how agents and gates
behave, or decide whether an agent passes, so they get the full loop. If you are unsure of
the class, use the stricter one.

## Acceptance-test lock (`sdlc.toml`)

- **Off (default):** Anthropic's playbook as written. Reviewers check that approved
  acceptance tests were not changed. CI warns about such edits, and the Claude Code hook logs
  them to `.sdlc/acceptance-edits.jsonl`. **Commit that log with your change**; CI repeats
  every new entry as a warning on the PR.
- **On:** the VibeOps experiment. Approved acceptance tests are pinned by hash. The hook
  blocks edits to them, and CI fails if they change.

## Hard rules

- **Never edit approved acceptance tests** or any `acceptance.lock`, and never run
  `gate.py lock`, in either mode. With the lock off, every such edit is logged and flagged
  for review; with it on, it is blocked. If a test looks wrong, say so and stop.
- **The edit log is append-only.** Never edit, shorten or delete
  `.sdlc/acceptance-edits.jsonl`. CI flags removed lines.
- **"Done" needs evidence.** Report the commands you ran and their output, not a summary of
  what you believe happened.
- **No new dependencies, network calls or secrets** without saying so in the PR, with a
  reason.
- **Don't widen scope.** Anything outside the intent goes in the PR as a suggestion.
- **Open questions get written down** in the spec or plan, never silently dropped.

## Commands

```bash
python scripts/gate.py check            # the SDLC gates (what CI runs)
python scripts/gate.py pr-check main    # the change-class check CI runs on a PR
python scripts/gate.py test             # acceptance tests of approved changes (vitest)
python scripts/gate.py language         # the repo's language
npm test                                # the app's unit tests (vitest)
npm run build                           # type check and production build
python -m pytest tests/sdlc             # tests for the gate tooling itself
```

The repo's language is set by `language` in `sdlc.toml`: `python` (the default) or
`typescript`. Write acceptance tests in that language. `gate.py test` runs them with its
runner (pytest, or Vitest through `npx`; run `npm ci` first) and fails unless every test file
ran and every test passed. A skipped test is not a pass. Never change test-runner config to
make tests stop running; `pr-check` flags such changes for the reviewer.

## Project-specific rules

Add your own architecture, style and domain rules below this line.

### blobsmash

- **Files never leave the browser.** No uploads, no backend, no analytics, no third-party
  requests. The built page's Content-Security-Policy in `vite.config.ts` (`connect-src 'self'`)
  must not be loosened. Any change to it is `Risk: higher`.
- **No CDN assets.** Fonts, scripts, styles and pdf.js assets are served from this site.
- **Heavy work runs in Web Workers** (`src/pdf/worker.ts`, `src/table/worker.ts`), never on the
  main thread.
- **Keep dependencies few.** Runtime dependencies are `@cantoo/pdf-lib`, `fflate` and
  `pdfjs-dist`. A new one needs a reason in the PR, including its size in the build.
- **Must keep working offline.** A new runtime file must be precached by the service worker
  (`src/sw.ts`, `tools/pwa.ts`).
- **Acceptance tests are vitest files** (`tests/acceptance/NNNN-slug/*.test.ts`), because
  `language = "typescript"` in `sdlc.toml`. `npm test` skips them (`--exclude` in
  `package.json`); `python scripts/gate.py test` runs those of approved changes with
  `vite.config.ts`, which must not exclude them.
- **Changes before 0000-repo-init** (PRs #1 to #8) were merged without change folders. Don't
  back-fill them; their behaviour is covered by the unit tests in `tests/`.
