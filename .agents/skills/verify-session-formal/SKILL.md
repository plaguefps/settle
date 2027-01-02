---
name: verify-session-formal
description: Use when changing how Settle's game room runs one event (engine step, draw settlement, save) or the setup handoff and turn timing it relies on. Check the bounded TLA+ model and the real engine and room behavior.
---

# Verify the room event, setup handoff, and turn timing

Promise: The room saves only settled records. The final placement is stored as a started game whose deck is already shuffled, a roll is stored with its dice already drawn, and paid builds happen only after a roll.

User harm: A stored record with a pending draw, or a placing room whose setup is already complete, would send every seat a view that no one can act on. A build before rolling would apply an action in the wrong phase.

## Run

From the repository root, run `node .agents/skills/verify-session-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the real engine and room tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Session.tla](references/Session.tla) with [Session.cfg](references/Session.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's suites and mutation controls. It uses the session skill's [shared runner](scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Run all five skills serially with `node .agents/skills/verify-session-formal/scripts/check-all.mjs`, adding `--mutations` to exercise the failing controls. The [all-checks entry point](scripts/check-all.mjs) calls each skill's own checker. The [chart renderer](scripts/render.mjs) regenerates the combined documentation with Pele 1.9.0; see [the rendering procedure](../../../docs/formal/README.md#regenerate-a-chart).

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `f9d835fe3edfcfc73b28bf17e270d967d46c3f5e`.

The model follows one `GameRoom` Durable Object. `apps/server/src/durable-objects/game-room/game-room.ts`: `webSocketMessage` reads the room, calls `step`, then `settle`, then `save`, then sends views, all inside `atomic` (no scheduler yield, so the Durable Object input gate admits no other event in between). `apps/server/src/durable-objects/game-room/room-state.ts`: `step` (start, setup attempts with the `startGame` handoff, turn attempts), `settle` and `drawOnce` (deck, dice, and theft draws from room `Entropy`). `packages/game-engine/src/setup.ts`: `attemptPlacement`, `projectSetup`. `packages/game-engine/src/game.ts`: `startGame`, `attemptTurn` (timing guard), `resolveDevelopmentDeck`, `resolveRoll`, `projectDraw`.

`Claim` and `Start` are lobby events; `Start` needs three or four seats. `Place` is one accepted setup attempt; the last one replaces the setup with a game that waits on its deck, in the same step. `Roll` leaves dice pending. `Settle` is one `drawOnce` iteration. `Save` writes the record and is enabled only once nothing is pending, which is what `settle` guarantees before `save`. `busy` stands for the input gate: no other event starts until `Save`. `Build`, `EndTurn`, and `Win` are ordinary accepted turn events; `Win` stands for a score-qualified own action, including a before-roll Knight, and does not compute points.

Tests: `apps/server/src/durable-objects/game-room/room-event.test.ts` checks both seat counts through a real placement sequence: every record before the last is placing, the last is playing one version later with no setup and no pending draw, while the unsettled step itself still waits on its deck; and a roll is stored with its dice drawn. Engine suites `setup.test.ts`, `turn.test.ts`, `build.test.ts`, and `awards.test.ts` check placement, turn timing, builds, and award-driven victory.

Bounds and assumptions: one to four claimed seats, three- and four-seat starts (12 or 16 placements), repeated ordinary turns. Seat identity, geometry, and seat rotation are collapsed. The seven roll and theft draws are settled by the same loop and modeled for the engine in the seven skill.

Outside the model: Seat removal, credentials, socket attachment, storage encoding and layout versions, entropy distribution, deadlines, and the per-seat view content (see the requests skill). The input gate itself is assumed, not tested: unit tests cannot interleave Durable Object events, so removing `atomic` is not one of the mutation controls.

Retired: the hot-seat deck shuffle request and retry, and the dice request failure and retry. The room draws inside the event that needs the draw and never stores or sends a pending or failed draw. The engine still exports `failRoll`, `failDevelopmentDeck`, and the `retry-deck` attempt, and its own suites test them, but no room path reaches them.

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real tests check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-session-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory and installs its pinned dependencies there. Each model mutation must make TLC report an invariant violation. Each source mutation changes one copied file, requires every named test to fail, and restores the file before the next. The restored model and all suites must pass again at the end. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

| Control                                                               | Kind   | Must fail                                                                                                                                   |
| --------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Build` enabled before rolling                                        | Model  | `StoredRoomIsSettled`                                                                                                                       |
| `Save` enabled with a draw pending                                    | Model  | `StoredRoomIsSettled`                                                                                                                       |
| The final placement keeps the room placing                            | Model  | `StoredRoomIsSettled`                                                                                                                       |
| `attemptTurn` requires before-roll timing for every attempt           | Engine | `awards.test.ts`: “acquires at five atomically and rejects a stale holder”, “retains an incumbent tie and transfers to a unique higher road” |
| `step` never starts the game after the final placement                | Room   | `room-event.test.ts`: both “stores the final placement as a started game …” cases                                                           |
| `settle` returns the room without drawing                             | Room   | `room-event.test.ts`: “stores the final placement … (3 seats)”, “resolves a roll inside the same event …”                                   |

Run [the cancellation regression](scripts/test-cancellation.mjs) on POSIX systems with `node .agents/skills/verify-session-formal/scripts/test-cancellation.mjs`. It interrupts a real mutation after the sandbox source changes, once with SIGINT and once with SIGTERM, and compares the engine, room, and client source files byte-for-byte.

Run [the failed-install regression](scripts/test-install-failure.mjs) with `node .agents/skills/verify-session-formal/scripts/test-install-failure.mjs`. It injects a failing dependency installer and checks that the disposable workspace is removed.

## Handle changes and failures

Compare covered files against the sync commit with `git diff f9d835fe3edfcfc73b28bf17e270d967d46c3f5e -- apps/server/src/durable-objects/game-room packages/game-engine/src/game.ts packages/game-engine/src/setup.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls or room event boundaries.

On a violation, read `/statechart` and replay each action against the real room and engine using their public APIs or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.
