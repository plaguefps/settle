# Validation record

Source correspondence baseline: `f9d835fe3edfcfc73b28bf17e270d967d46c3f5e`. Local hot-seat is gone, so the checkers were rebuilt on the room path. Production source is unchanged. Two tests were added as mutation kill targets: `apps/server/src/durable-objects/game-room/room-event.test.ts` (room event boundaries) and one `apps/web/src/online.story.test.ts` case (a reconnect snapshot of the held view is dropped).

## Passing checks

- `node .agents/skills/verify-session-formal/scripts/check-all.mjs`: five bounded models pass with their engine, room, and client suites. TLC reports 85 session, 372 request, 18 seven, 37 trade, and 84 development distinct states. These are separate graphs, not an exhaustive combined-game graph.
- `FORMAL_KEEP_SCRATCH=1 node .agents/skills/verify-session-formal/scripts/check-all.mjs --mutations`: nine model controls violate their invariants, ten source controls fail every named test, and the restored baselines pass.
- `node .agents/skills/verify-session-formal/scripts/test-cancellation.mjs`: real SIGINT and SIGTERM interruptions leave the working engine (`game.ts`), room (`room-state.ts`), and client (`connections/room.ts`) sources byte-identical.
- `node .agents/skills/verify-session-formal/scripts/test-install-failure.mjs`: an injected installer failure leaves no temporary workspace.
- `vpr test`, `vpr build`, and `vp check --deny-warnings` pass (the existing large-chunk build advisory remains).
- `/statechart` from public `PlagueFPS/skills` at `d060767cb01ea149f576ce1b2cc74d6db691b542` produced the new session (85 states, 7 chart states) and request (372 states, 5 chart states) charts and reports; both list every configured invariant and `NoDeadlock` as holding. Pele 1.9.0 rendered all five Mermaid files; the seven, trade, and development SVGs came out byte-identical to the checked-in ones.

## Deliberate failing controls

| Control                                                    | Evidence from the real code run                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Engine timing guard requires before-roll for every attempt | Two `awards.test.ts` award and victory cases fail                                                   |
| Room `step` never starts the game                          | Both seat counts of the room-event handoff case fail: the stored room is still `placing`            |
| Room `settle` returns without drawing                      | The stored final placement still waits on its deck, and the roll case never reaches a playable game |
| Engine `rejectToken` skips the token check                 | `turn.test.ts` stale, wrong-seat, wrong-phase and restarted delivery case fails                     |
| Room `step` drops the turn attempt `wrong-seat` check      | `room-state.test.ts` accepts another seat's offered attempt                                         |
| Room `viewFor` projects the host's view for every seat     | `room-state.test.ts` per-seat hand and per-seat view cases fail                                     |
| Client `isNewer` uses greater-or-equal                     | `room.test.ts` strict order case and the reconnect-snapshot Story fail                              |
| Discard subtraction reversed                               | Both three- and four-seat every-order discard cases fail in `seven.test.ts`                         |
| Discard token checked against the current revision         | Every-order discards and the stale, duplicate and closed-window case fail in `seven.test.ts`        |
| First discard moves to the robber                          | Both three- and four-seat every-order discard cases fail in `seven.test.ts`                         |
| Owing-seat check dropped                                   | Every-order discards and the stale, duplicate and closed-window case fail in `seven.test.ts`        |
| Trade debit reversed                                       | Atomic multi-resource hand deltas fail in `negotiation.test.ts`                                     |
| Action-card OR changed to AND                              | Ready/new separation and promotion cases fail in `development.test.ts`                              |

Two verification gaps were found and repaired while choosing kill tests. The existing Story “drops a view that is older than or equal to the one held” still passed with `isNewer` weakened to greater-or-equal, because re-adopting an equal view leaves the held frame equal; only the unit test caught it. The new reconnect Story shows the user-visible effect: an equal snapshot would clear a shown rejection. Disabling the room handoff crashed `room-state.test.ts` during collection rather than failing a named case, so the focused `room-event.test.ts` became its kill target. Neither is a production bug.

Each model control also violated its configured invariant. These intentional failures show that the checks can fail; they are not current-code findings. All temporary engine, room, and client changes are confined to disposable workspace copies; working source remains unchanged even on cancellation. A mutation anchor that no longer matches exactly once fails before any copy. `check.mjs` retains detailed failure logs in its temporary directory when `FORMAL_KEEP_SCRATCH=1`; rerun it to regenerate the evidence.

## Limits

No current-code violation was established within these abstractions and test cases. The Durable Object input gate that makes each room event atomic is assumed, not mutation-tested. View privacy rests on the `viewFor` control and its tests, not on a model. Bounds and assumptions are in each local skill and the [verification guide](README.md). The models are manually maintained and are not extracted from TypeScript. Concrete tests exercise correspondence but do not prove a refinement relation. No fairness or liveness property is checked.
