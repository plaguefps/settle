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
revision zero in deck-pending. Hands and occupancy become canonical. The snapshot retains no
setup prefix, bank balance, supply counters, or history.

`attemptTurn({ game, attempt })` accepts a `RollAttempt` in before-roll ready or an
`EndTurnAttempt`, `BuildAttempt`, or `MaritimeAttempt` in after-roll ready. Capture the attempt's `TurnToken` from the displayed
generation, revision, and active seat. Acceptance returns `{ kind: "accepted",
game }`. Rejection returns `{ kind: "rejected", reason }` without a replacement
game. Token checks precede phase and revision-capacity checks. `TurnRejection`
distinguishes stale tokens, wrong seats, wrong phases, exhausted revisions, unknown
or occupied targets, distance, disconnection, invalid city upgrades, insufficient
resources, and exhausted piece supplies.

An accepted roll increments revision and enters `roll-pending`. Store that game
before requesting external dice, and carry its `progress.activity.request` unchanged.
`resolveRoll({ game, request, dice })` accepts deterministic `Dice`.
`failRoll({ game, request })` returns the same turn frame to before-roll ready.
Both completion paths require the matching pending request and increment revision
again. A retry needs a fresh captured token. Roll initiation reserves N+8 safe revision increments, where N is the seat count, so seven resolution can finish with one failed draw and retry.

Non-seven production aggregates all settlements and cities per seat and resource.
Cities produce two cards. The bank is nineteen minus all hands for that resource.
If supply covers demand, everyone receives their claim. Otherwise multiple
entitled seats receive nothing, while a sole entitled seat receives the remaining
cards up to its claim. Each resource pays independently from pre-roll hands.
Roads and desert produce nothing. Seven grants nothing and enters `discarding` or `moving-robber`. Outstanding seats discard once in roster order. Each exact five-resource vector must equal half the actor hand, rounded down. Movement changes only Game.robber. Adjacent opposing building owners, including empty hands, become explicit victim choices. Nonempty choices commit a TheftRequest before entropy. resolveTheft maps a bounded card index cumulatively in Resource.literals order and transfers one card; failTheft consumes the request into theft-failed. Retry preserves the victim with fresh identity. Completion returns actions with the original seven.
Game.robber owns the live hex location and starts at Board.robber on setup handoff. Production excludes that hex before resource claims and finite-bank shortages are calculated. Board.robber remains the generated starting location.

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
buildings, generation, revision, derived UI status, seat colors and hands, derived
supplies, and bank. Its `turn` supplies captured roll, legal affordable build, and
end-turn attempts. A pending roll supplies its request. Seven supplies its current decision and
no ordinary actions. `unavailable` reports revision exhaustion without changing
the derived UI status. Roll attempts reserve N+8 increments. Builds require two and end turn one. Acceptance and projection share the same private build predicate.

Development cards, networking, and persistence controls belong to later work. Run `vpr @settle/game-engine#test` for the headless
tests. Scarcity and exhausted-piece tests use validated deterministic snapshots;
they do not demonstrate public browser play.

Roll acceptance and projection share an N+8 revision reserve. Build acceptance needs two increments and end turn one. Pending theft needs two; a fresh retry needs three. Finite entropy failures can exhaust retries, in which case projection requires restart. CardVector reuses the exact Hand codec; TheftRequest counts whole hands up to 95 and TheftIndex spans 0..94 with a request-relative bound. All completion fields must match the canonical request.

## Maritime exchanges

`MaritimeAttempt` contains `{ kind: "maritime", expected: TurnToken, give: Resource, receive: Resource }`. Only the active seat in `actions` can exchange distinct resources. `projectGame` exposes per-resource `turn.rates` and at most twenty captured executable `turn.maritime` attempts. Preserve the complete attempt until delivery.

Rates derive privately from current buildings at either endpoint of each `port.edge`. Settlements and cities qualify. Generic ports give 3:1; matching outgoing-resource ports give 2:1; the default is 4:1. The lowest rate wins. Roads, proximity, incoming-resource matches, and robber position have no effect.

Acceptance pays the exact derived rate and receives one card. Insufficient holdings return `unaffordable`; an empty requested bank returns `bank-shortage`; identical resources return `same-resource`. Rejection changes nothing. Acceptance changes only the active hand and revision. The bank remains nineteen minus all hands. Maritime commands reserve two revision increments so end turn remains executable.

`CardVector` is the exported exact five-resource integer codec, with each count between zero and nineteen. It retains unknown keys until the exact-key check, then decodes to the hand fields. Discards and game hands use this same codec.

## Bilateral negotiation

`actions` requires `offer: Option<TradeOffer>`. `TradeTerms` contains strict `CardVector` give and receive bundles. Both must be positive with disjoint resource support. `TradeOffer` contains from, to, and terms. One participant must be the active seat.

`ProposeTradeAttempt` captures expected, to, and terms. `CounterTradeAttempt` captures expected and terms; the recipient becomes the new proposer. `AcceptTradeAttempt` and `CloseTradeAttempt` carry only expected. All use the existing pure `attemptTurn`. The recipient alone accepts or counters. Either participant closes. No cards move on proposal, counter, or close. Acceptance rechecks both hands, transfers both bundles atomically, and clears the offer. The bank is unchanged.

`projectGame` exposes proposal editing contexts in ordinary actions. An open offer projects a distinct `trade-offered` turn with canonical terms, executable accept or its rejection, optional counter context, and close attempts for both participants. It omits ordinary capabilities. The engine also rejects direct build, maritime, roll, and end-turn attempts while an offer is open. Requests may exceed recipient holdings; safe close remains available.

Every accepted transition advances global revision. Proposal and counter reserve three increments; acceptance and close reserve two. Offered snapshots require two remaining increments. Closing preserves the original active seat and dice and leaves capacity to end turn. Captured stale responses cannot affect a replacement offer.

### Longest Road and victory

`Game.awards.longestRoad` stores historical ownership. `projectGame` derives each seat's `roadLength`, `buildingPoints`, `longestRoad`, and `points`. Road length is the exact longest edge-simple trail, including disconnected networks below five pieces. Vertices may repeat. Opponent buildings terminate continuation; owned buildings do not. The exhaustive search has at most fifteen owned edges.

A unique leader at five or more takes Longest Road. A qualified incumbent retains a maximum tie. Tied new leaders leave it unheld. Roads and settlements reconcile ownership within their accepted revision. Settlements give one point, cities two, and Longest Road two.

At ten points on the active seat's turn, construction enters `terminal` immediately. End turn checks the incoming seat before rolling. Off-turn players may have ten points. Terminal projections contain only the winner, no executable actions. Attempts and delayed entropy completions reject without changing the snapshot. Restart remains an application action.

## Turn ownership

`Game.progress` is running with one `turn` and one `activity`, or finished with
its winner and retained `turn`. `TurnFrame` owns the active seat, timing, and
`actionCardUsed`. Timing is before-roll or after-roll with the actual dice.
Activities never copy that seat or dice. The discard queue actor can differ
from the frame owner. Entropy requests retain their captured tokens.

Ready owns the sole optional trade offer. An offer requires after-roll timing.
Seven activities require real after-roll dice totaling seven. Roll failure
preserves the before-roll frame. Robber and theft completion preserve the original timing frame, including a before-roll Knight. End turn creates an incoming before-roll frame with an unused
action-card allowance. Finished retains winning timing and has no activity.

`GameView.phase` is derived status for the UI. It is not accepted as canonical
Game state. Revision capacity uses the existing activity floors. Before-roll
ready has no static roll reserve floor, so an exhausted incoming turn remains
valid and projects unavailable.

## Development cards and initialization

The browser stores the pending Game before shuffling `standardDeck()` with Effect
Random.shuffle. `resolveDevelopmentDeck({ game, request, deck })` validates the
exact 25-card multiset and pending request. `failDevelopmentDeck` consumes that
request. A captured `retry-deck` attempt reserves a fresh request. Both outcomes
advance revision once. Running and finished progress own `remaining`; pending
and failed progress have no deck.

Each seat owns development `ready`, `new`, and `played` arrays. The Game schema
checks the complete per-kind partition. Played cards exclude VP. End turn
promotes the outgoing seat's new cards into ready. An action card must be ready,
and the persistent frame allows only one action card across pre-roll and
post-roll play.

`buy-development` atomically pays one ore, wool, and grain and takes the first
remaining card. An empty deck rejects without payment. All effects use captured
TurnTokens through attemptTurn.

- `play-knight` spends the card and allowance before entering robber movement.
  It creates no discards and preserves real turn timing. Failed theft locks the
  victim; retry does not restore the card.
- `play-road-building` starts up to two `free-road` attempts. Geometry and
  supplies match paid roads, without resource payment. Each placement recomputes
  legal continuations.
- `play-year-of-plenty` takes a strict resource CardVector atomically from the bank.
- `play-monopoly` takes every opponent's selected resource, including zero yield.

Policy inferences selected for this implementation require a second free road
when possible, forbid Road Building with no first placement, and finish it
automatically when supply or geometry prevents continuation. Plenty takes exactly
min(2, total bank cards) and is unavailable at bank zero. A winning committed
step ends remaining effect work immediately.

Largest Army derives from played Knights. Three qualify; the incumbent retains
maximum ties and a unique higher army takes the award. The accepted scoring
boundary combines public building/award points with ready and new VP cards.
Only the active frame owner can win. Finished progress retains the frame and
physical deck facts and rejects attempts and entropy.

`projectGame` exposes public card counts and played Knights without held kinds,
hidden points, or deck order during play. `projectLocalDevelopment({ game, seat })`
deliberately exposes the active local seat's ready/new cards and executable
captured buy/play attempts. It is shared-screen presentation, not online
authorization. The terminal winner projection includes exact total and hidden
contribution. Browser buy/play controls, deliberate hand reveal, and free-road input consume these captured attempts.

Continuation reserve is N+8 before roll and 1 after roll. Knight requires 4+C,
Road Building 3+C, and atomic plays 1+C. Moving, choosing, pending theft, and
retry require 3+C, 2+C, 1+C, and 2+C respectively. Free roads require remaining
placements+C. Automatic completion and victory add no revision. Deck pending
requires one increment, retry two, and failed zero. Ready does not impose a
future-card floor.

`LocalDevelopmentView.remaining` exposes the public deck count and `cost` exposes the purchase cost. The projection still contains private ready/new kinds and must only be requested for deliberate local active-seat presentation.
