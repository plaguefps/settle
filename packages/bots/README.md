# @settle/bots

The decision core of Settle's heuristic bot. The game room calls it for every decision owed by a seat the host gave to a bot, for every decision an absent seat owes, and when a seat's decision clock runs out (`apps/server/src/durable-objects/game-room/timeouts.ts`), giving it only `viewFor` that seat. [Bots](../../docs/bots.md) describes its behaviour, known limits, and future work.

## API

- `decide(view: BotView): Effect<Option<BotAttempt>>` returns the attempt a seat submits for the decision it owes, or none when it owes nothing. A `BotView` is the value `viewFor` sends that seat: a lobby, a `PlacementView`, or a `PlayerView`, each with the public board. Every attempt is one the engine projected into that view, except a discard and the cards of a trade offer, which the bot composes from its own hand. It accepts an offer only when the view carries `accept`, and proposes only to the seats in `proposals`. So the caller decides who trades, and whom a bot may still ask this turn, by what it leaves in the view.
- `Weights` and `reserve` are the tunable numbers, each documented in `src/weights.ts`. `vpr --filter @settle/server sweep` plays whole games to measure a change to them.

`src/goal.ts` holds what the bot is saving for and `src/trade.ts` how it judges and makes offers. Both the answer to an offer and the bot's own offers pass one test, `agrees`.
