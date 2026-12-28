---
name: verify-seven-formal
description: Use when changing Settle's seven resolution state machine or its guards, effects, or tests. Check the bounded TLA+ model and real engine behavior.
---

# Verify seven resolution

Promise: Every owing seat discards half its hand exactly once, in any order, and the robber moves only after the last discard; the victim stays locked across retry, and resource transfers conserve cards.

User harm: A skipped or repeated discard, a robber move before every discard, or a duplicate theft would give a seat extra cards or cost one too many. A discard made stale by another seat's discard would block the seven.

## Run

From the repository root, run `node .agents/skills/verify-seven-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the relevant real engine tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Seven.tla](references/Seven.tla) with [Seven.cfg](references/Seven.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's tests and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

Last confirmed source commit: `71bc7ba3`, the merged simultaneous discards change on `effect-rewrite`.

`packages/game-engine/src/game.ts`: `DiscardWindow`, `completeRoll` (seven branch), `discard`, `sevenAttempt`, `completeTheft`, `resolveTheft`, `failTheft`, and the discard-window checks in `isValidGame`. `packages/game-engine/src/seven.test.ts` exercises concrete three- and four-seat windows with two, three, and four owing seats discarding in every order from tokens captured before any discard, stale, duplicate, non-owing, wrong-count and closed-window rejections, exact revision reserves, index mapping, and failed draws.

Engine only. On the room path, `step` in `apps/server/src/durable-objects/game-room/room-state.ts` passes each discard, robber move, and victim choice to `attemptTurn` after checking the socket's seat, and `settle` resolves the theft draw with room entropy in the same event. The room therefore never stores `theft-pending` and never reaches `Fail` or `Retry`: those steps describe the engine's exported `failTheft` and `retry-theft` path, which only the engine suite exercises. Room seat binding and freshness are covered by the requests skill.

`Discard(s, t)` lets any seat `s` still in `owing` discard four cards with token `t`, which must equal `opened`, the window's revision; it removes `s` from `owing`, advances `revision`, and moves to the robber only when `owing` empties, or straight to `ready` when a friendly robber has no hex to go to. `revision` advancing while `opened` stays fixed is the engine's token design: one seat's discard leaves the other's token valid. `times` counts each seat's discards. `Move` combines legal robber relocation with the branches for no victim and for a choice of victims. `MoveAndTake` is the move that leaves one victim, whom it robs at once; it and `Choose` commit the victim and request. `Fail`, `Retry`, and `Draw` follow the engine activity variants. The ready state retains the roller.

Bounds and assumptions: Two owing seats with eight cards each, one roller with zero cards who owes nothing, one abstract resource; one victim choice among the two seats. Retries start only below revision 5 (two discards and one choice precede them). `bank` counts cards returned by discarding, not the full 19-card supply. `SimultaneousAndConserved` requires conserved cards, at most one discard per seat, `owing` holding exactly the seats that have not discarded, no discard by the roller, and no phase past discarding while a seat still owes.

Outside the model: Hex geometry, including the rules that the robber may not block only its mover and that a friendly robber keeps off the hexes of seats below three points (`rules.test.ts`), five-resource vectors, weighted theft selection, which seats are victims (opponents beside the robber who hold a card), three- and four-owing windows, maximum-safe-integer capacity, and Knight timing. Concrete engine tests supplement these abstractions, including every order of two, three, and four owing seats. A stored layout 1 or 2 record holding the old ordered queue loads as a window opened at its stored revision; `room-state.test.ts` covers that upgrade.

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real engine suites check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-seven-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory and installs its pinned dependencies there. The model mutation must make TLC report an invariant violation. The source mutation changes the copied engine file, requires every named test to fail, and restores the file; the restored model and suite must then pass again. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. The all-checks entry point runs subsystems serially. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

Source mutations in `discard`, each required to fail “3 seats discard at once in every order with roller C” and “4 seats discard at once in every order with roller C”: discard subtraction becomes addition; the first discard moves to the robber; the token is checked against the current revision instead of the window's (also fails “rejects stale, duplicate, non-owing, wrong-count and closed-window discards”); the owing-seat check is dropped (also fails that rejection case). Model mutations, each required to violate `SimultaneousAndConserved`: discard adds cards; the robber moves after any discard; a discarding seat stays owing.

## Handle changes and failures

Compare covered files against the sync commit with `git diff 71bc7ba3 -- packages/game-engine/src/game.ts packages/game-engine/src/seven.test.ts apps/server/src/durable-objects/game-room/room-state.ts`. Review the named functions, not just the model. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls.

On a violation, read `/statechart` and replay each action against the real engine using its public API or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.

Move the sync commit forward only after confirming correspondence, rerunning baseline and mutation checks, and regenerating charts. Use `/maintain-formal-verification-skill` after covered code changes without a corresponding verification update.
