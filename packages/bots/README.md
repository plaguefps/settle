# @settle/bots

A heuristic bot for base Catan. It is the decision core only: rooms, clocks, and takeover belong to later work. [Bots](../../docs/bots.md) describes its expected behaviour, known limits, and future work.

## Input and output

`decide(view)` returns `Effect<Option<BotAttempt>>`. The input is a `BotView`: one seat's own view, the same value `viewFor` sends that seat's socket. It is a lobby, a `PlacementView`, or a `PlayerView`, each with the public board. Only `own` holds a hand or development cards. Other seats appear as public counts, and the deck is a count. The type cannot hold a `Game`, a `Setup`, or the room record, and tests pin that with `@ts-expect-error`.

The output is always an attempt the engine projected into that view: a legal vertex, edge, build, bank trade, development play, robber move, or victim. The bot composes only a discard, from its own hand and the projected `required` count. It returns none when the seat owes nothing. It draws no randomness; equal scores keep the earliest projected option.

## Heuristics

All weights live in `src/weights.ts`.

| Decision            | Rule                                                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial settlement  | Highest `vertexValue`: `pip` per production pip, `diversity` per distinct resource, `newResource` per pip of a resource not yet produced, plus a port bonus.                       |
| Initial road        | Highest `roadValue`: the best open spot within `roadReach` vertices, discounted by `roadDecay` per vertex.                                                                         |
| Before the roll     | Roll. Play a ready Knight first only when the robber sits on one of its own hexes.                                                                                                 |
| Goal                | Fewest missing cards among settlement (a reachable open spot), city (an own settlement), and road (no reachable spot, but a road leads to one). Otherwise a development card.      |
| Development play    | Knight if the robber blocks it; Year of Plenty if it narrows the goal; Monopoly if opponents hold at least `monopolyMinimum`; Road Building with two roads in supply; else Knight. |
| Build               | City first by the production it doubles, then settlement by `vertexValue`, then a valuable road when the goal is a road or brick and lumber remain spare.                          |
| Development card    | Buy when paying leaves the goal no further away.                                                                                                                                   |
| Bank trade          | Receive only what the goal lacks; give only cards above `reserve`. Trade when spare cards cover the shortfall, or the hand holds more than `crowdedHand`.                          |
| Discard             | Exactly the required count, one at a time from the resource it holds most of.                                                                                                      |
| Robber              | Most opponent production blocked, scaled by `robberLeader` per public point, plus `robberSteal` if someone there holds cards. Its own buildings cost `robberOwnPenalty` each.      |
| Victim              | Most cards, then most public points.                                                                                                                                               |
| Trades with players | Declines every offer and never proposes one.                                                                                                                                       |

Because the bot never gives away a card below `reserve` and only receives cards its goal lacks, a bank trade is never undone, so every turn ends.

Scoring reads public board topology and occupancy. Its open-spot test is an estimate for planning. The engine decides legality.

## Tests

`src/decide.test.ts` covers each decision kind with small fixtures built from real engine projections. `apps/server/src/durable-objects/game-room/bot-game.test.ts` plays whole three- and four-seat games through the room functions with seeded randomness, giving each bot only `viewFor` its own seat.
