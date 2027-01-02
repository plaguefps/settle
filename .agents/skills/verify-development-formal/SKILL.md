---
name: verify-development-formal
description: Use when changing Settle's development-card turns state machine or its guards, effects, or tests. Check the bounded TLA+ model and real engine behavior.
---

# Verify development-card turns

Promise: A seat plays at most one action card per turn and may select only a ready card.

User harm: Playing a new card immediately or playing twice grants extra actions.

## Run

From the repository root, run `node .agents/skills/verify-development-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the relevant real engine tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Development.tla](references/Development.tla) with [Development.cfg](references/Development.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's tests and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `f9d835fe3edfcfc73b28bf17e270d967d46c3f5e`.

`packages/game-engine/src/game.ts`: `developmentAttempt`, `attemptTurn` (end-turn promotion), `completeRoll` (retained frame), `settleTransition`; `packages/game-engine/src/development.test.ts` exercises actual ready/new inventories, card effects, victory, and timing.

Engine only. On the room path, `step` in `apps/server/src/durable-objects/game-room/room-state.ts` passes card purchases and plays to `attemptTurn` after checking the socket's seat, and `settle` resolves a Knight's theft in the same event. Ready and new cards reach only their owner's view (`projectFor`; the requests skill's `viewFor` control). Room seat binding and freshness are covered by the requests skill.

`Play(source)` allows only ready inventory and sets `used` before a non-winning effect. `Continue` abstracts Knight completion or free-road placement without resetting the frame. `Roll` keeps the allowance. `Buy` puts a card in `fresh`. `EndTurn` promotes and resets. `Win` abstracts an already-qualified winning play or purchase in one step, including a before-roll Knight; score qualification is assumed.

Bounds and assumptions: Two initially ready cards; at most one new card per turn; two abstract turns. `EndTurn` skips the intervening seats and represents the next turn of this seat after its outgoing promotion. Card kinds share one allowance.

Outside the model: A proof of every card effect, resource choice validation, Largest Army calculation, score thresholds, opponent turns, road geometry, and actual deck order.

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real engine suites check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-development-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory and installs its pinned dependencies there. The model mutation must make TLC report an invariant violation. The source mutation changes the copied engine file, requires every named test to fail, and restores the file; the restored model and suite must then pass again. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. The all-checks entry point runs subsystems serially. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

Replace the allowance/inventory rejection OR with AND in `developmentAttempt`; `development.test.ts` must fail “keeps old and newly bought same-kind cards separate and carries allowance through a roll” and “buys the top card atomically, charges exact cost and promotes only at outgoing turn end”. Removing the model’s allowance/source guard violates `OncePerTurn`.

## Handle changes and failures

Compare covered files against the sync commit with `git diff f9d835fe3edfcfc73b28bf17e270d967d46c3f5e -- packages/game-engine/src/game.ts packages/game-engine/src/development.test.ts apps/server/src/durable-objects/game-room/room-state.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls.

On a violation, read `/statechart` and replay each action against the real engine using its public API or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.
