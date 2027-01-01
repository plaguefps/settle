---
name: verify-requests-formal
description: Use when changing how Settle's game room accepts or rejects client commands, how it projects views per seat, or how a browser tab orders views, answers, drops, and reconnects. Check the bounded TLA+ model and the real engine, room, and client behavior.
---

# Verify room commands and views

Promise: The room applies a command only for the socket's own seat and only from the state it was captured from, so a stale, duplicate, or forged command never applies. Each tab adopts only a strictly newer view of its own seat, and a lost answer is never resent.

User harm: A delayed or repeated click could apply an action twice or against a state the player never saw. A frame naming another seat could act for that seat. A reconnect snapshot of the view already held could reset the page.

## Run

From the repository root, run `node .agents/skills/verify-requests-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the real engine, room, and client tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Requests.tla](references/Requests.tla) with [Requests.cfg](references/Requests.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's suites and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `f9d835fe3edfcfc73b28bf17e270d967d46c3f5e`.

Room, in `apps/server/src/durable-objects/game-room/`: `game-room.ts` `webSocketMessage` takes the seat from the socket attachment, never from the frame, then calls `step`, saves, sends the caller its view, then `Accepted`, then every other socket its view; a rejection sends only `Rejected`. `fetch` sends the current view on every upgrade. `room-state.ts`: `step` rejects a setup or turn attempt whose seat is not the socket's (`wrong-seat`) before the engine sees it; `viewFor` projects one seat's view with `projectPlacement` or `projectFor`. Engine, in `packages/game-engine/src/game.ts`: `rejectToken` rejects a token whose generation or revision is not current (`stale-token`) and a seat that is not the actor. Client, in `apps/web/src/`: `connections/room.ts` `isNewer` orders views by room version, then generation and revision; `app/root.ts` `updateApp` ignores frames from an old socket epoch, settles `pending` only on its own id, abandons `pending` on a drop without resending, and `receive` refuses a view for another seat.

The model has one tab holding seat `own`. Other seats and other tabs appear only through `Elsewhere`, a room event that moves the version on and hands the next decision to `other`. `Act` captures a command from the held view; its frame may name either seat. `RoomEvent` is one atomic room event: accept when the frame names the socket's seat, that seat is the actor, and the token is the current version; otherwise reject. Accepted events push the new view to every open socket and `Accepted` to the caller's own socket; replies to a closed or replaced socket are lost. `Receive` delivers frames in socket order. `Drop` abandons the pending action and the old socket's frames; `Reconnect` opens a new epoch whose first frame is the current view; `CommandLost` drops a command still on a closed socket. The room version stands in for the engine token: every accepted turn changes the revision, so an attempt is current exactly when no transition was accepted since it was captured.

Tests: `packages/game-engine/src/turn.test.ts` (stale, wrong-seat, wrong-phase delivery); `apps/server/src/durable-objects/game-room/room-state.test.ts` (another seat's offered attempts rejected before the engine, stale or duplicate submits rejected with the state unchanged, each seat sent exactly its own hand and held cards, views encoded for one seat); `apps/web/src/connections/room.test.ts` (strictly newer view order); `apps/web/src/app/root.story.test.ts` (older and equal views dropped, old epochs ignored, another seat's view refused, rejections and either answer order, an unanswered action abandoned and never resent, a reconnect snapshot of the held version dropped).

Bounds and assumptions: one tab, two sends, one reconnect, and one move by another seat. Socket frames are ordered; the room sends a caller its view before `Accepted`, and the Story suite covers the reverse order.

Outside the model: The lobby's `configure` requests, which a tab tracks in `sharing` beside `pending`, so a `start` or a seat change may follow one before its answer (covered by the settings tests in `root.story.test.ts`). Engine legality beyond the token and seat, the first view after a load, seat claims, removal and refusals, socket backoff and probes, reply timeouts, malformed and oversized frames, storage, and the input gate itself (assumed; unit tests cannot interleave Durable Object events). View privacy is not modeled; the per-seat projection is a source control on `viewFor`.

Retired: the hot-seat pending-board request, the client-side deck shuffle and dice request identities, and generation restart invalidation. These no longer exist: the room creates the board once, draws inside each event, and never restarts a generation. The engine still checks generation inside `rejectToken`, and its own suites still test the failure and retry paths for deck, dice, and theft draws, but no room path reaches them.

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real tests check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-requests-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory and installs its pinned dependencies there. Each model mutation must make TLC report an invariant violation. Each source mutation changes one copied file, requires every named test to fail, and restores the file before the next. The restored model and all suites must pass again at the end. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

| Control                                                           | Kind   | Must fail                                                                                                                                                                   |
| ----------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room accepts a token that is not the current version              | Model  | `RoomCommands`                                                                                                                                                              |
| Room trusts the seat a frame names                                | Model  | `RoomCommands`                                                                                                                                                              |
| Tab adopts a view equal to the one it holds                       | Model  | `RoomCommands`                                                                                                                                                              |
| `rejectToken` skips the generation and revision check             | Engine | `turn.test.ts`: “rejects stale, wrong-seat, wrong-phase and restarted delivery without replacement state”                                                                   |
| `step` drops the turn attempt `wrong-seat` check                  | Room   | `room-state.test.ts`: “rejects every offered attempt submitted from another seat, before the engine sees it”                                                                |
| `viewFor` projects the host's game view for every seat            | Room   | `room-state.test.ts`: “sends each seat exactly its own true hand and held cards, and no other seat's”, “projects each seat's view for that seat alone”                       |
| `isNewer` uses greater-or-equal                                   | Client | `room.test.ts`: “takes only a strictly newer view”; `root.story.test.ts`: “keeps a shown rejection when a reconnect re-sends the view it already holds”                   |

## Handle changes and failures

Compare covered files against the sync commit with `git diff f9d835fe3edfcfc73b28bf17e270d967d46c3f5e -- apps/server/src/durable-objects/game-room packages/game-engine/src/game.ts packages/protocol/src/messages.ts apps/web/src/connections/room.ts apps/web/src/online.ts apps/web/src/app/online.ts apps/web/src/app/root.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with room event boundaries and client update messages.

On a violation, read `/statechart` and replay each action against the real room and client using their public APIs or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.
