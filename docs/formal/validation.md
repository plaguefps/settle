# Validation record

Source correspondence baseline: `c94301055db6536cefa57804cb07e3c8e5d2c40c`. The accompanying Story change adds the missing old-result-first arrival order to the existing new-board test. Production source is unchanged.

## Passing checks

- `node .agents/skills/verify-session-formal/scripts/check-all.mjs --mutations`: five passing bounded models, five invariant-violating model controls, seven failing source controls, restored baselines passing.
- `vpr test`: repository task passed, including lint regression tests, game-model, game-engine, and web suites.
- `vpr build`: production build passed (existing large-chunk advisory remains).
- `vp check --deny-warnings`: formatting, lint, and types passed without warnings.
- `/statechart`: reports beside each Mermaid source; 16 request states, 17 seven states, 37 trade states, 84 development states, and 42 session states. These are separate graphs, not an exhaustive combined-game graph.
- Pele 1.9.0 rendered all five Mermaid files. The HTML preview had no console messages.

## Review follow-up validation

- Mutation runs now use independent workspace copies. All five models and seven source controls still pass their expected checks there.
- `node .agents/skills/verify-session-formal/scripts/test-cancellation.mjs` passes both real SIGINT and SIGTERM interruption cases; working `game.ts` and `main.ts` remain byte-identical.
- `node .agents/skills/verify-session-formal/scripts/test-install-failure.mjs` fails before the setup cleanup fix and passes after it: an injected installer failure leaves no temporary workspace.
- The portable chart command was run from a fresh clone of public `PlagueFPS/skills` at `d060767cb01ea149f576ce1b2cc74d6db691b542` and produced the same 42-state session result.
- Chromium opened `flows.html` and all five standalone SVG files in both light and dark modes. Computed chart text/background contrast exceeds 4.5:1 in each case.

## Deliberate failing controls

| Control                          | Evidence from the real code run                                                               |
| -------------------------------- | --------------------------------------------------------------------------------------------- |
| Engine freshness guard removed   | Guarded turn lifecycle assertions fail in `turn.test.ts`                                      |
| Pending board equality removed   | The new-board Story expected the newer request to remain pending but received `Option.none()` |
| Discard subtraction reversed     | Both three- and four-seat ordered-discard cases fail in `seven.test.ts`                       |
| Trade debit reversed             | Atomic multi-resource hand deltas fail in `negotiation.test.ts`                               |
| Action-card OR changed to AND    | Ready/new separation and card-effect cases fail in `development.test.ts`                      |
| Ordinary action timing reversed  | Build and award/victory cases fail in the session engine suites                               |
| Final-placement handoff disabled | Both seat-count Stories fail with “Expected pending deck before shuffle”                      |

The original board-result Story did not catch the pending-board mutation: it delivered the newer result first, so the older result was ignored because nothing remained pending. The strengthened Story delivers the older result while the newer request is pending, verifies that the newer request survives, then completes it and delivers a duplicate old result. This is a verification gap found and repaired, not a production bug.

Each model control also violated its configured invariant. These intentional failures show that the checks can fail; they are not current-code findings. All temporary engine and app changes are confined to disposable workspace copies; working source remains unchanged even on cancellation. `check.mjs` retains detailed failure logs in its temporary directory when `FORMAL_KEEP_SCRATCH=1`; rerun it to regenerate the evidence.

## Limits

No current-code violation was established within these abstractions and test cases. Bounds and assumptions are in each local skill and the [verification guide](README.md). The models are manually maintained and are not extracted from TypeScript. Concrete tests exercise correspondence but do not prove a refinement relation. No fairness or liveness claim is made.
