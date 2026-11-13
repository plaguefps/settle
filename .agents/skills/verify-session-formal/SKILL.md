---
name: verify-session-formal
description: Use when changing Settle's session handoff and turn timing state machine or its guards, effects, or tests. Check the bounded TLA+ model and real engine behavior.
---

# Verify session handoff and turn timing

Promise: Final placement replaces Setup atomically with Game, and paid builds happen only after a roll.

User harm: A retained setup or pre-roll build could apply actions to the wrong game phase.

## Run

From the repository root, run `node .agents/skills/verify-session-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the relevant real engine and Foldkit Story tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Session.tla](references/Session.tla) with [Session.cfg](references/Session.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's tests and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Run all five skills serially with `node .agents/skills/verify-session-formal/scripts/check-all.mjs`, adding `--mutations` to exercise the failing controls. The [all-checks entry point](scripts/check-all.mjs) calls each skill's own checker. The [chart renderer](scripts/render.mjs) regenerates the combined documentation with Pele 1.9.0; see [the rendering procedure](../../../docs/formal/README.md#regenerate-a-chart).

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `c94301055db6536cefa57804cb07e3c8e5d2c40c`. This records the source baseline, not the later commit that adds this skill.

`apps/web/src/main.ts`: `Session`, `AttemptedPlacement`, `accepted`, deck/roll result handlers (Foldkit correspondence checked by `apps/web/src/main.story.test.ts`). `packages/game-engine/src/setup.ts`: `attemptPlacement`, `projectSetup`; `packages/game-engine/src/game.ts`: `startGame`, `attemptTurn`, `completeRoll`, `checkVictory`. Engine suites: setup, turn, build, awards. Story tests check app updates and Commands; browser rendering is outside the proof.

`Place` combines the final engine placement and synchronous app handoff in one app update. `DeckComplete` enables the first turn. `RollComplete` is an ordinary non-seven result. `Build` records any paid action before rolling. `EndTurn` resets timing. `Win` represents a score-qualified own action, including before-roll Knight victory; it does not calculate points.

Bounds and assumptions: Both three- and four-seat placement counts (12/16 pieces), deck failure/retry, dice failure/retry, and repeated normal turns. Geometry and seat rotation are collapsed; `rolled` records timing. Seven and development interruptions are separate models.

Outside the model: Placement geometry, exact snake-order actor identity, deck identity, victory scoring and hidden points, turn seat rotation, browser rendering, and interruptions modeled in the other skills.

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real engine suites check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-session-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory, installs its pinned dependencies, changes the copied engine source, requires a behavior-test failure, and reruns the passing baseline after restoring the sandbox file. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. For this subsystem it also mutates the copied app guard and requires a Story failure, then restores the sandbox file. It also requires an invariant violation from a broken model. The all-checks entry point runs subsystems serially. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

Allow ordinary build attempts only in before-roll timing by changing the `attemptTurn` timing guard; engine build/turn behavior tests fail. The model mutation enables `Build` before rolling and violates `AtomicHandoffAndTiming`.

Run [the cancellation regression](scripts/test-cancellation.mjs) on POSIX systems with `node .agents/skills/verify-session-formal/scripts/test-cancellation.mjs`. It interrupts a real mutation after the sandbox source changes, once with SIGINT and once with SIGTERM, and compares both working source files byte-for-byte.

Run [the failed-install regression](scripts/test-install-failure.mjs) with `node .agents/skills/verify-session-formal/scripts/test-install-failure.mjs`. It injects a failing dependency installer and checks that the disposable workspace is removed.

## Handle changes and failures

Compare covered files against the sync commit with `git diff c94301055db6536cefa57804cb07e3c8e5d2c40c -- packages/game-engine/src/game.ts packages/game-engine/src/turn.test.ts apps/web/src/main.ts packages/game-engine/src/setup.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls or app update boundaries.

On a violation, read `/statechart` and replay each action against the real engine using its public API or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.

App mutation: disable the completed-placement handoff; the atomic handoff Story must fail.
