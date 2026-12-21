# @settle/bots

The decision core of Settle's heuristic bot. The game room calls it for every decision owed by a seat the host gave to a bot, for every decision an absent seat owes, and when a seat's decision clock runs out (`apps/server/src/durable-objects/game-room/timeouts.ts`), giving it only `viewFor` that seat. [Bots](../../docs/bots.md) describes its behaviour, known limits, and future work.

## API

- `decide(view: BotView): Effect<Option<BotAttempt>>` returns the attempt a seat submits for the decision it owes, or none when it owes nothing. A `BotView` is the value `viewFor` sends that seat: a lobby, a `PlacementView`, or a `PlayerView`, each with the public board. Every attempt is one the engine projected into that view, except a discard and the cards of a trade offer, which the bot composes from its own hand. It accepts an offer only when the view carries `accept`, confirms only from `confirmations`, and proposes only when the view carries `proposal`. So the caller decides who trades, and whether a bot may still offer this turn, by what it leaves in the view.
  When several moves are about equally good, it picks one with Effect's `Random`. Run it with `Random.withSeed` to repeat a choice.
- `Weights` holds the tunable numbers, each documented in `src/weights.ts`. `vpr --filter @settle/server sweep` plays whole games to measure a change to them, and `--against` compares the bot with another checkout's.

## Source

| File                                          | Contents                                                                                                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hand.ts`, `income.ts`                        | Sums over cards; `roundsTo`, the rounds an income needs to pay a cost; and `speed`, the points a round an income makes.                                   |
| `board.ts`                                    | One seat's reading of the board: its income, the spots it can reach, its longest road, and `nearBest`, which keeps the choices about as good as the best. |
| `awards.ts`                                   | What Longest Road and Largest Army would take and bring.                                                                                                  |
| `goal.ts`                                     | The plans open to the seat, the one it saves for, and `worth`, what a hand is worth. Every choice among hands goes by `worth`.                            |
| `win.ts`                                      | A run of moves that wins this turn.                                                                                                                       |
| `turn.ts`, `bank.ts`, `trade.ts`, `robber.ts` | The decisions of a game. Both the answer to an offer and the bot's own offers pass one test, `agrees`.                                                    |
| `placement.ts`                                | Initial placement.                                                                                                                                        |

`decide` does not search ahead or simulate later moves.
