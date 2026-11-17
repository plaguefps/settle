---
name: verify-trade-formal
description: Use when changing Settle's bilateral trading state machine or its guards, effects, or tests. Check the bounded TLA+ model and real engine behavior.
---

# Verify bilateral trading

Promise: An offer changes hands only when its current recipient accepts, and the transfer conserves each resource.

User harm: An unauthorized acceptance or incorrect debit could create cards or spend another seat’s hand.

## Run

From the repository root, run `node .agents/skills/verify-trade-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the relevant real engine tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Trade.tla](references/Trade.tla) with [Trade.cfg](references/Trade.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's tests and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `f9d835fe3edfcfc73b28bf17e270d967d46c3f5e`.

`packages/game-engine/src/game.ts`: `trade`, `validTerms`, `holds`; `attemptTurn` dispatch and negotiation blocking. `packages/game-engine/src/negotiation.test.ts` exercises response permissions, both participant directions, three/four seats, stale tokens, affordability, and all five resources.

Engine only. On the room path, `step` in `apps/server/src/durable-objects/game-room/room-state.ts` rejects any proposal, counter, acceptance, or close whose token names a seat other than the socket's, so the model's participant `a` is the socket's seat. Each seat's view shows only its own hand (requests skill). Room seat binding and freshness are covered by the requests skill.

`Propose` installs an offer containing the active seat. `Counter` is recipient-only and swaps participants. `Accept` checks recipient and captured revision, transfers the projected resource atomically, and closes the offer. `Close` is participant-only and changes no hand. The active turn owner stays fixed.

Bounds and assumptions: Three seats, seat 1 active; a single negotiation with up to two counters; two cards per seat for one projected resource; a one-card give leg of a valid two-resource trade. The opposite leg and affordability are assumed valid in the model.

Outside the model: Invalid terms, local draft parsing, maritime rates, second-resource quantities, repeated negotiations across turns, and room socket handling (see the requests skill).

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real engine suites check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-trade-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory and installs its pinned dependencies there. The model mutation must make TLC report an invariant violation. The source mutation changes the copied engine file, requires every named test to fail, and restores the file; the restored model and suite must then pass again. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. The all-checks entry point runs subsystems serially. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

Credit the proposer instead of debiting it in `trade`; `negotiation.test.ts` must fail “supports both active orientations for three and four seats with atomic multi-resource payments”. The model mutation makes the same change and violates `ConservedAndAuthorized`.

## Handle changes and failures

Compare covered files against the sync commit with `git diff f9d835fe3edfcfc73b28bf17e270d967d46c3f5e -- packages/game-engine/src/game.ts packages/game-engine/src/negotiation.test.ts apps/server/src/durable-objects/game-room/room-state.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls.

On a violation, read `/statechart` and replay each action against the real engine using its public API or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.
