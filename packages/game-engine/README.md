# Game engine

`createSetup({ board, seatCount, generation })` starts Settle board setup for
three or four fixed seats. `attemptPlacement({ setup, attempt })` returns an
accepted setup or a rejection reason. `projectSetup(setup)` derives pieces,
legal targets, supplies, resource hands, and progress.

The accepted placement prefix is the only rule state beside the board, seat
count, first seat, rules, and generation. Each settlement is followed by a road touching that
settlement. Seats follow the snake order from the setup's
`first` seat, which also rolls first in the game. `createSetup` starts with seat A;
`withFirst(seat)(setup)` returns an empty setup that another seat starts. A second settlement grants its adjacent
productive resources immediately. Setup ends after two pairs per seat.

Capture an attempt's expected generation and step from the displayed progress.
Preserve that token until delivery. For a restart, create a setup with a strictly
larger generation. Generations must be nonnegative safe integers. At exhaustion,
do not reuse a generation within the same local model lifetime.

The `Setup` schema validates restored prefixes with the placement rules. It
assumes valid board geometry from `@settle/game-model`. The engine does not repair
arbitrary topology. Callers decode external input with Effect Schema before
calling the typed synchronous functions.

## Rules a table chooses

`GameRules` holds what a table chooses before its game: `pointsToWin` (3 to 14),
`cardLimit` (5 to 18), `friendlyRobber`, and `bankHidden`. `ruleLimits` exports the
ranges and `standardRules` the usual game, which `createSetup` starts with.
`withRules(rules)(setup)` returns the setup with other rules, and `startGame` carries
them into the `Game`, where they never change.

Under `friendlyRobber` the robber may not go to a hex beside a building of any seat,
the mover's included, that shows fewer than `friendlyPoints`. Hidden points do not
count, because opening a hex would reveal them. When no other hex is open, the robber
stays and the turn goes on without a `moving-robber` activity, after a seven, the last
discard, or a Knight.

A projection's `piles` says how thick each pile of the bank looks, from 0 (empty) to 4,
a quarter of a full pile at a time. With `bankHidden`, its `bank` and `deck` are `None`
and `piles` is all it tells. A `bank-shortage` rejection still says that the bank
cannot pay, so a hidden bank offers a Year of Plenty for any piles that are not empty,
and playing it for two of a kind may be refused. The cards the bank pays or takes back stay public, as at a table.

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
Roads and desert produce nothing. Seven grants nothing and enters `discarding` or `moving-robber`, or goes straight to actions when `friendlyRobber` leaves the robber no hex. Every seat holding more cards than `rules.cardLimit` owes one discard, and all owing seats discard at the same time, in any order. Each exact five-resource vector must equal half that seat's hand, rounded down. The robber moves only after the last owing seat has discarded. The robber may go to any other hex, but not to one where the mover has the only buildings. Movement changes only Game.robber. Adjacent opposing building owners who hold a card are the victims: with none the turn goes on, a single one is robbed at once, and two or more become explicit choices. Either way a TheftRequest is committed before entropy. resolveTheft maps a bounded card index cumulatively in Resource.literals order and transfers one card; failTheft consumes the request into theft-failed. Retry preserves the victim with fresh identity. Completion returns actions with the original seven.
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

`projectFor({ game, viewer })` returns a schema-backed `PlayerView` for one
seated viewer. It carries complete roads and buildings, generation, revision,
public status, the bank and deck counts unless the rules hide them, the bank's piles, and one public summary per seat with
card counts, supplies, and scores. Only `own` holds a resource hand and ready
and new development cards, and it always belongs to the viewer. No field can
hold another seat's hand, development cards, the deck order, or hidden victory
points before the game finishes. Callers authorize the viewer against the roster
before projecting.

`turn` holds executable attempts only for a viewer who may act now. The active
seat gets roll, build, maritime, proposal, development, end-turn, free-road,
robber, and victim attempts. Every seat that still owes a discard gets its own discard token.
During an open offer, every other seat gets its current response, accept or its
rejection, decline, and counter, while the offeror gets executable confirmations
for accepted or countered seats, optional replace, and close. Every other viewer
gets `none`. `unavailable` reports revision exhaustion.
Roll attempts reserve N+8 increments. Builds require two and end turn one.
Acceptance and projection share the same private build predicate.

Pending and failed random draws are never part of `PlayerView`. They project as
the public status that preceded the draw, with no attempts. `projectDraw({ game })`
returns the pending deck, roll, or theft request, or the failed draw's recovery,
for the room, which owns randomness. The room resolves every draw itself and
never sends a `DrawView`. `actingSeat({ game })` names a seat
whose input the game awaits: the first owing seat in roster order during
discards, the first pending respondent (or offeror when none is pending) during
an open offer, or the active seat.

`projectSetup` derives the whole setup, which the room reads to detect completion. `projectPlacement({ setup,
viewer })` returns a schema-backed `SetupView` for one seated viewer. Only
`own` holds a resource hand; every seat shows a card count. Only the seat that
must place receives the captured token and legal targets; every other viewer
gets `waiting`. Networked rooms send `SetupView`, never `SetupProjection`.

The player-view suite states the privacy guarantee as a property: a view reveals
nothing beyond what public play reveals. Games that differ only in other seats'
hands, held development cards, and deck order encode to the same view. The
property covers generated play, free roads, pending and failed draws, and a
finished game.

Development cards, networking, and persistence controls belong to later work. Run `vpr @settle/game-engine#test` for the headless
tests. Scarcity and exhausted-piece tests use validated deterministic snapshots;
they do not demonstrate public browser play.

Roll acceptance and projection share an N+8 revision reserve. Build acceptance needs two increments and end turn one. Pending theft needs two; a fresh retry needs three. Finite entropy failures can exhaust retries, in which case projection requires restart. CardVector reuses the exact Hand codec; TheftRequest counts whole hands up to 95 and TheftIndex spans 0..94 with a request-relative bound. All completion fields must match the canonical request.

## Maritime exchanges

`MaritimeAttempt` contains `{ kind: "maritime", expected: TurnToken, terms: TradeTerms }`. Only the active seat in `actions` can exchange distinct resources. `projectFor` gives the active seat per-resource `turn.rates` and at most twenty captured executable `turn.maritime` attempts, each for one card. Exchanges stack: one attempt may give full sets of several resources and receive as many cards as `bankPays` counts for them, such as three brick and three ore for two lumber at 3:1. A stacked attempt keeps the `expected` token of a projected one. Preserve the complete attempt until delivery.

Rates derive privately from current buildings at either endpoint of each `port.edge`. Settlements and cities qualify. Generic ports give 3:1; matching outgoing-resource ports give 2:1; the default is 4:1. The lowest rate wins. Roads, proximity, incoming-resource matches, and robber position have no effect.

Acceptance pays exactly the cards given and receives one card for each full set. Insufficient holdings return `unaffordable`; a set that is not full, or a wrong number of cards received, returns `invalid-trade`; too few cards in the bank return `bank-shortage`; a resource on both sides returns `same-resource`. Rejection changes nothing. Acceptance changes only the active hand and revision. The bank remains nineteen minus all hands. Maritime commands reserve two revision increments so end turn remains executable.

`CardVector` is the exported exact five-resource integer codec, with each count between zero and nineteen. It retains unknown keys until the exact-key check, then decodes to the hand fields. Discards and game hands use this same codec.

## Open-table negotiation

`actions` requires `offer: Option<TradeOffer>`. `TradeTerms` contains strict `CardVector` give and receive bundles. Both must be positive with disjoint resource support. `TradeOffer` contains `from` (always the active seat), `terms`, `openedRevision`, and `responses` (one `SeatTradeResponse` per non-offeror seat in roster order, initialized to `pending`). Every `countered` response carries terms in `offer.from`'s orientation (`give` = what the offeror gives, `receive` = what the respondent gives).

`ProposeTradeAttempt` captures `expected` and `terms` and is active-seat only. When no offer is open it opens one; when an offer is open it replaces it atomically using `openedRevision`, resetting all responses to `pending`. `RespondTradeAttempt` captures `expected` (at `openedRevision`) and `response` (`accepted`, `declined`, or `countered`), allowing simultaneous responses and response changes; if every non-offeror seat is `declined`, the offer closes immediately. `ConfirmTradeAttempt` captures `expected` (at `openedRevision`), `partner`, and `terms`, verifies bait-and-switch protection against the partner's current accepted/countered terms, rechecks both hands, transfers both bundles atomically, and closes the offer. `CloseTradeAttempt` closes the offer for the offeror with no card movement. The bank is unchanged.

`projectFor` gives the active seat `proposal: Option<TurnToken>` in ordinary actions; non-active seats get `none`. While an offer is open, the public status carries `offer` with every seat's current response. Each non-offeror seat's `responding` turn holds its `current` response, executable `accept` or `rejection`, `decline`, and optional `counter` token. The offeror's `offering` turn holds executable `confirmations` for each accepted or countered seat whose transfer succeeds, optional `replace` token, and `close`. Neither holds ordinary capabilities, and the engine rejects direct build, maritime, roll, development, and end-turn attempts while an offer is open.

Every accepted transition advances global revision. Opening, replacing, and non-closing responses reserve three increments; confirming, closing, and auto-closing final declines reserve two. Offered snapshots require two remaining increments. Closing preserves the original active seat and dice and leaves capacity to end turn. Captured stale responses cannot affect a replacement offer.

### Longest Road and victory

`Game.awards.longestRoad` stores historical ownership. `projectFor` derives each seat's `roadLength`, `buildingPoints`, `longestRoad`, and `points`. Road length is the exact longest edge-simple trail, including disconnected networks below five pieces. Vertices may repeat. Opponent buildings terminate continuation; owned buildings do not. The exhaustive search has at most fifteen owned edges.

A unique leader at five or more takes Longest Road. A qualified incumbent retains a maximum tie. Tied new leaders leave it unheld. Roads and settlements reconcile ownership within their accepted revision. Settlements give one point, cities two, and Longest Road two.

At `rules.pointsToWin` points on the active seat's turn, construction enters `terminal` immediately. End turn checks the incoming seat before rolling. Off-turn players may have that many points. Terminal projections contain only the winner, no executable actions. Attempts and delayed entropy completions reject without changing the snapshot. Restart remains an application action.

## Turn ownership

`Game.progress` is running with one `turn` and one `activity`, or finished with
its winner and retained `turn`. `TurnFrame` owns the active seat, timing, and
`actionCardUsed`. Timing is before-roll or after-roll with the actual dice.
Activities never copy that seat or dice. Discarding seats can differ from the
frame owner. Entropy requests retain their captured tokens.

## Discard window

A seven with owing seats opens a `DiscardWindow`: `opened`, the revision the
roll's completion produced, and `owing`, the seats still to discard in roster
order. `PlayerView.phase` shows `owing` to every seat; hand counts are already
public. Only an owing viewer's `turn` holds a discard, with its `required`
count and a token whose revision is `opened`, not the current revision.

Each accepted discard still advances `Game.revision`, but it changes neither
`opened` nor any other seat's token, so a seat's captured discard stays valid
while other seats discard first. A discard is refused as `stale-token` when its
generation or revision does not match the open window, which covers tokens
from an earlier window and every discard after the window closed. It is refused
as `wrong-seat` when the seat is not in `owing`: a seat that already discarded,
or one that never owed. Removing the seat from `owing` is what makes a
discard single-use. Wrong counts or cards the seat does not hold are
`invalid-discard`. Ordinary attempts during the window, including the
roller's robber move, are refused. The last discard enters `moving-robber`,
or returns to actions when `friendlyRobber` leaves the robber no hex.

Validation keeps `owing` nonempty, distinct, in roster order, and limited to
seats holding more cards than the card limit. Only discards advance the revision inside
a window, so `revision - opened + owing.length` never exceeds the seat count.
The window floor reserves one increment per owing seat plus the robber move.

Ready owns the sole optional trade offer. An offer requires after-roll timing.
Seven activities require real after-roll dice totaling seven. Roll failure
preserves the before-roll frame. Robber and theft completion preserve the original timing frame, including a before-roll Knight. End turn creates an incoming before-roll frame with an unused
action-card allowance. Finished retains winning timing and has no activity.

`PlayerView.phase` is derived public status. It is not accepted as canonical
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

`projectFor` exposes public card counts and played Knights without held kinds,
hidden points, or deck order during play. The viewer's own ready and new cards
and its captured buy and play attempts appear in its own view. The terminal
winner projection includes exact total and hidden contribution for every viewer.
Browser buy/play controls, deliberate hand reveal, and free-road input consume
these captured attempts.

Continuation reserve is N+8 before roll and 1 after roll. Knight requires 4+C,
Road Building 3+C, and atomic plays 1+C. Moving, choosing, pending theft, and
retry require 3+C, 2+C, 1+C, and 2+C respectively. Free roads require remaining
placements+C. Automatic completion and victory add no revision. Deck pending
requires one increment, retry two, and failed zero. Ready does not impose a
future-card floor.

`PlayerView.deck` exposes the public deck count, or none under `bankHidden`, and `DevelopmentCost` the purchase cost.
