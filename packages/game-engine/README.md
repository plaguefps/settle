# Game engine

`createSetup({ board, seatCount, generation })` starts local base Catan setup for
three or four fixed seats. `attemptPlacement({ setup, attempt })` returns an
accepted setup or a rejection reason. `projectSetup(setup)` derives pieces,
legal targets, supplies, resource hands, and progress.

The accepted placement prefix is the only rule state beside the board, seat
count, and generation. Each settlement is followed by a road touching that
settlement. Seats follow the snake order. A second settlement grants its adjacent
productive resources immediately. Setup ends after two pairs per seat.

Capture an attempt's expected generation and step from the displayed progress.
Preserve that token until delivery. For a restart, create a setup with a strictly
larger generation. Generations must be nonnegative safe integers. At exhaustion,
do not reuse a generation within the same local model lifetime.

The `Setup` schema validates restored prefixes with the placement rules. It
assumes valid board geometry from `@settle/game-model`. The engine does not repair
arbitrary topology. Callers decode external input with Effect Schema before
calling the typed synchronous functions.

## Normal turns

`startGame({ setup })` transfers a complete setup to a validated `Game` at
revision zero. Hands and occupancy become canonical. The snapshot retains no
setup prefix, bank balance, supply counters, or history.

`attemptTurn({ game, attempt })` accepts a `RollAttempt` in `awaiting-roll` or an
`EndTurnAttempt` or `BuildAttempt` in `actions`. Capture the attempt's `TurnToken` from the displayed
generation, revision, and active seat. Acceptance returns `{ kind: "accepted",
game }`. Rejection returns `{ kind: "rejected", reason }` without a replacement
game. Token checks precede phase and revision-capacity checks. `TurnRejection`
distinguishes stale tokens, wrong seats, wrong phases, exhausted revisions, unknown
or occupied targets, distance, disconnection, invalid city upgrades, insufficient
resources, and exhausted piece supplies.

An accepted roll increments revision and enters `roll-pending`. Store that game
before requesting external dice, and carry its `phase.request` unchanged.
`resolveRoll({ game, request, dice })` accepts deterministic `Dice`.
`failRoll({ game, request })` returns the same seat to `awaiting-roll`.
Both completion paths require the matching pending request and increment revision
again. A retry needs a fresh captured token. Roll initiation reserves two safe
revision increments so either completion path can finish.

Non-seven production aggregates all settlements and cities per seat and resource.
Cities produce two cards. The bank is nineteen minus all hands for that resource.
If supply covers demand, everyone receives their claim. Otherwise multiple
entitled seats receive nothing, while a sole entitled seat receives the remaining
cards up to its claim. Each resource pays independently from pre-roll hands.
Roads and desert produce nothing. Seven grants nothing and enters `seven-paused`,
which blocks rolls, builds, and end turn. Failure recovery cannot undo an accepted seven.
Game.robber owns the live hex location and starts at Board.robber on setup handoff. Production excludes that hex before resource claims and finite-bank shortages are calculated. Board.robber remains the generated starting location. Seven still pauses play in this increment.

End turn rotates A, B, C, optionally D, then A. It increments revision and enters
`awaiting-roll` without dice. The engine owns no randomness.

## Construction and projection

`BuildAttempt` carries a captured `TurnToken` and a `BuildTarget` for a road edge,
settlement vertex, or city vertex. Acceptance spends `BuildingCosts`, changes
occupancy, and increments revision once. It preserves the current dice and action
phase, so a seat can build repeatedly before ending its turn. Canonical hands
return spent cards to the derived bank. A city replaces an owned settlement at
the same vertex and returns that settlement to the derived supply.

Roads connect at an owned building or through an empty endpoint with an owned
incident road. An opponent building blocks that endpoint. Roads beyond a cut can
extend from their other empty endpoints. Settlements require an owned incident
road and at least two edges from every building. Cities require an owned
settlement. Every purchase requires an available piece and the exact resource
cost.

`projectGame({ game })` returns a schema-backed `GameView` with complete roads and
buildings, generation, revision, canonical phase, seat colors and hands, derived
supplies, and bank. Its `turn` supplies captured roll, legal affordable build, and
end-turn attempts. A pending roll supplies its request. Seven supplies dice and
no ordinary actions. `unavailable` reports revision exhaustion without changing
the canonical phase. Roll attempts reserve two increments. Builds and end turn
require one. Acceptance and projection share the same private build predicate.

Browser normal-turn integration, seven resolution, networking, and persistence
controls belong to later work. Run `vpr @settle/game-engine#test` for the headless
tests. Scarcity and exhausted-piece tests use validated deterministic snapshots;
they do not demonstrate public browser play.
