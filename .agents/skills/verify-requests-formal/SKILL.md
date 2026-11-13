---
name: verify-requests-formal
description: Use when changing Settle's request lifecycle state machine or its guards, effects, or tests. Check the bounded TLA+ model and real engine behavior.
---

# Verify request lifecycle

Promise: Only a result carrying the current generation and revision may complete a pending request.

User harm: A delayed result could change a restarted game or complete a retry twice.

## Run

From the repository root, run `node .agents/skills/verify-requests-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the relevant real engine and Foldkit Story tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Requests.tla](references/Requests.tla) with [Requests.cfg](references/Requests.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's tests and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `c94301055db6536cefa57804cb07e3c8e5d2c40c`. This records the source baseline, not the later commit that adds this skill.

`packages/game-engine/src/game.ts`: `rejectToken`, `attemptTurn` (retry-deck and roll), `completeRoll`, `completeDevelopmentDeck`, `completeTheft`. The model is a common request-identity abstraction, not a separate simulation of each result payload. `apps/web/src/main.ts`: `reset`, `pendingMatches`, `CompletedGenerateBoard`, and result handlers are checked through `apps/web/src/main.story.test.ts`, including out-of-order board deliveries and reset.

`Request` reserves a revision and stores the request before effects run. `Complete(g,r)` accepts only that request. `Fail` consumes a revision; `Retry` captures another. `Restart` abstracts creation of a fresh generation. Rejected deliveries are unchanged state.

Bounds and assumptions: Two generations (one restart); request creation or retry only below revision 3; completions can reach revision 4. Arbitrary candidate results within generations 0–1 and revisions 0–4. No wraparound.

Outside the model: Board seeds, deck contents, dice distributions, request payload equality beyond generation/revision, integer exhaustion, and renderer acknowledgements.

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real engine suites check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-requests-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory, installs its pinned dependencies, changes the copied engine source, requires a behavior-test failure, and reruns the passing baseline after restoring the sandbox file. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. For this subsystem it also mutates the copied app guard and requires a Story failure, then restores the sandbox file. It also requires an invariant violation from a broken model. The all-checks entry point runs subsystems serially. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

Disable the generation/revision check in `rejectToken`; the guarded turn lifecycle tests reject the altered engine. The model mutation removes identity matching and violates `CurrentRequestOnly`.

## Handle changes and failures

Compare covered files against the sync commit with `git diff c94301055db6536cefa57804cb07e3c8e5d2c40c -- packages/game-engine/src/game.ts packages/game-engine/src/turn.test.ts apps/web/src/main.ts packages/game-engine/src/setup.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls or app update boundaries.

On a violation, read `/statechart` and replay each action against the real engine using its public API or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.

App mutation: remove pending board request equality; the out-of-order delivery Story must fail.
