# @settle/bots

The decision core of Settle's heuristic bot. The game room calls it for every decision owed by a seat the host gave to a bot, for every decision an absent seat owes, and when a seat's decision clock runs out (`apps/server/src/durable-objects/game-room/timeouts.ts`), giving it only `viewFor` that seat. [Bots](../../docs/bots.md) describes its behaviour, known limits, and future work.

## API

- `decide(view: BotView): Effect<Option<BotAttempt>>` returns the attempt a seat submits for the decision it owes, or none when it owes nothing. A `BotView` is the value `viewFor` sends that seat: a lobby, a `PlacementView`, or a `PlayerView`, each with the public board. Every attempt is one the engine projected into that view, except a discard, which the bot composes from its own hand.
- `Weights` and `reserve` are the tunable numbers, each documented in `src/weights.ts`.
