---
name: verify-trade-formal
description: Use when changing Settle's open-table trading state machine or its guards, effects, or tests. Check the bounded TLA+ model and real engine behavior.
---

# Verify open-table trading

Promise: Cards change hands only when the offeror confirms an agreed partner's current terms, all-decline closes the offer automatically, and every transfer conserves each resource.

User harm: An unauthorized confirm, bait-and-switch term mismatch, stale replacement response, or incorrect debit could create cards or execute terms a partner no longer agrees to.

## Run

From the repository root, run `node .agents/skills/verify-trade-formal/scripts/check.mjs`. Install dependencies with `vp install --frozen-lockfile` first. The command runs TLC in a temporary directory and then the relevant real engine tests through `vp`. It fails on either kind of error.

Install `mise` and put it on PATH. The runner installs checksum-pinned TLC 1.7.4 and Temurin Java 25 through mise. For an existing installation, set both `JAVA` (binary path) and `TLA2TOOLS` (jar path). Node must satisfy the root package manifest. The model and config live in `references/` beside this skill; [view.mjs](references/view.mjs) gives chart labels. Use [Trade.tla](references/Trade.tla) with [Trade.cfg](references/Trade.cfg). No production code is generated from the model.

The local [check entry point](scripts/check.mjs) declares this subsystem's tests and mutation controls. It uses the session skill's [shared runner](../verify-session-formal/scripts/lib/check.mjs), which owns temporary TLC runs and disposable mutation workspaces. Keep subsystem-specific configuration in this skill.

Read every TLA+ result with `/statechart`. Use that skill's current instructions to run the checked-in spec, config, and view from a scratch directory outside the repo, with a new output directory. It produces the chart and plain-language shortest violation paths. Do not reuse a previous report as proof of a new run.

## Coverage and correspondence

`packages/game-engine/src/game.ts`: `trade`, `validTerms`, `holds`, `readyTurn`, `isValidGame`; `attemptTurn` dispatch and negotiation blocking. `packages/game-engine/src/negotiation.test.ts` exercises open-table offers, simultaneous responses, response changes, counters in offeror orientation, offer replacement, auto-close on all-decline, bait-and-switch protection, affordability, revision boundaries, and three/four seats.

Engine only. On the room path, `step` in `apps/server/src/durable-objects/game-room/room-state.ts` rejects any trade attempt whose token names a seat other than the socket's, so the model's acting seat is the socket's seat. Each seat's view shows only its own hand (requests skill). Room seat binding and freshness are covered by the requests skill.

`Propose` lets only the active seat (seat 1) open a new offer or atomically replace an open offer (resetting all other seats' responses to `pending` and advancing `openedRevision`). `Respond` lets any non-offeror seat reply simultaneously against `openedRevision` (`accepted`, `declined`, or `counter1`/`counter2`), change its response freely while open, and auto-closes the offer when every non-offeror seat is `declined`. `Confirm` lets only the offeror execute a transfer with one non-offeror partner whose current response matches the confirmed terms (`AgreedTerm(p)`), conserving cards and closing the offer. `Close` lets only the offeror close the offer with no hand changes. The active turn owner stays fixed.

Bounds and assumptions: Three seats, seat 1 active; up to one offer replacement and `MaxRev = 5`; two cards per seat for one projected resource; two distinct valid trade terms (`OfferTerms = {1, 2}`) representing the give leg in the offeror's orientation. The opposite leg and respondent affordability are assumed valid in the model.

Outside the model: Invalid terms, local draft parsing, maritime rates, second-resource quantities, repeated negotiations across turns, and room socket handling (see the requests skill).

All models permit unchanged steps to represent rejected inputs and idle users. Their deadlock checks do not prove eventual completion. No fairness or liveness property is checked. TLA+ explores a hand-maintained abstraction, not TypeScript execution; the real engine suites check representative correspondence, not exhaustive refinement.

## Prove the check can fail

Run `node .agents/skills/verify-trade-formal/scripts/check.mjs --mutations`. This copies the workspace into a temporary directory and installs its pinned dependencies there. Each model mutation must make TLC report an invariant violation. Each source mutation changes the copied engine file, requires every named test to fail, and restores the file; the restored model and suite must then pass again. Working source is never changed, including on SIGINT, SIGTERM, or SIGKILL. The all-checks entry point runs subsystems serially. Cancellation can leave a disposable temporary directory, but cannot leave working source mutated. Set `FORMAL_KEEP_SCRATCH=1` to retain mutation test logs.

- Credit the offeror instead of debiting it in `trade`; `negotiation.test.ts` must fail “supports open-table offers, acceptance, and atomic multi-resource payments for three and four seats”. The model mutation makes the same change and violates `ConservedAndAuthorized`.
- Skip the bait-and-switch term equality check in `confirm-trade`; `negotiation.test.ts` must fail “protects against bait-and-switch on confirm and replaces offers atomically”. The model mutation drops `t = AgreedTerm(p)` and violates `ConservedAndAuthorized`.
- Skip auto-close on all-decline in the model; TLC violates `ConservedAndAuthorized`.

## Handle changes and failures

Review `packages/game-engine/src/game.ts`, `packages/game-engine/src/negotiation.test.ts`, and `apps/server/src/durable-objects/game-room/room-state.ts` whenever trading rules change. Update the model when behavior intentionally changes. Keep atomic actions aligned with synchronous engine calls.

On a violation, read `/statechart` and replay each action against the real engine using its public API or the existing fixture tests. Treat a path that does not reproduce as a modeling error until evidence shows otherwise. Report confirmed code findings without changing product code or weakening invariants. Tool or parsing failures are not verification passes.
