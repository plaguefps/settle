# Bots

This page says what Settle's bot does, what it does not do, and where it is going. It describes expected behaviour for players and contributors. The [bots package README](../packages/bots/README.md) gives its API, [`weights.ts`](../packages/bots/src/weights.ts) holds every weight, and the [roadmap](roadmap.md) tracks progress.

## Purpose

Bots have two jobs, built in two milestones.

- **Stand-in for an absent player (milestone eight).** A bot keeps a game moving when a player is away. It aims to play legal, sensible base Catan so that the absent player's seat is not wrecked and nobody else is handed a win. It is not meant to be strong.
- **Opponent chosen on purpose (milestone nine).** A player adds bots to a room so one person can play a complete game alone. These bots must be a fair challenge, and they trade. This is required before release.

This page describes the milestone eight bot.

## What a bot sees

A bot sees exactly what that seat's browser would see, and nothing more:

- its own resources and development cards;
- the public board, buildings, robber, and bank counts;
- for every other seat, only public facts: card counts, development card counts, points, and remaining pieces;
- the deck as a count.

It never sees another seat's hand, another seat's development cards, or the order of the deck. Tests check that the bot cannot be handed the full game.

Every move it makes is one the rules engine listed as legal for that seat. The only move it puts together itself is a discard, chosen from its own hand.

## When a bot plays

In milestone eight a bot takes over a seat when that seat's clock runs out. The clocks, the takeover, and rejoining are set out under milestone eight in the [roadmap](roadmap.md). In short:

- the bot makes only the decision whose clock ran out, or plays out a placement whose clock ran out;
- when a seat's placement or turn clock runs out, the seat becomes absent: the bot plays out that turn, the room disconnects the player for inactivity, and the bot plays every later decision that seat owes as soon as it arrives;
- the bot waits about half a second before each move, so players can follow;
- the player takes the seat back by joining again and continues from wherever the bot left off, with normal clocks.

**Status.** Rooms keep a clock for every decision a seat owes, and the bot plays when one runs out:

| Decision                                             | Clock                                                                                                          | When it runs out                                                                  |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| A seat's initial placement turn                      | 180 s                                                                                                          | The bot places the settlement and the road.                                       |
| Before the roll                                      | 10 s                                                                                                           | The room rolls for the seat.                                                      |
| The turn after the roll                              | 60 s; each action that seat chooses (build, buy, card play, bank trade, acceptance) adds 15 s, up to 90 s left | The bot plays out the rest of the turn, playing no development card, and ends it. |
| Moving the robber, choosing a victim, each free road | 10 s each                                                                                                      | The bot makes that choice.                                                        |
| A trade offer or counter                             | 10 s, fresh for each                                                                                           | The offer is cancelled; the bot does not answer it.                               |
| A discard window                                     | 15 s, shared by every owing seat                                                                               | The bot discards for every seat still owing.                                      |

The turn clock pauses during a discard window and while a robber, victim, or free-road clock runs, but not during a trade offer, and offers add no time. Year of Plenty and Monopoly are chosen as the card is played, so they run on the turn clock. When playing out a placement, the bot waits half a second between moves and reads the seat's view again after each wait, so a move the player makes meanwhile counts. Deadlines are kept by the room and survive it sleeping or restarting. Every seat sees every clock as a countdown.

**Absent seats.** A placement or turn clock running out makes a seat absent; a roll, robber, victim, free-road, trade, or discard clock running out does not. The room closes every socket of an absent seat with close code 4002 (`inactive`), refuses any move from it, and lists it as absent in every seat's view. While a seat is absent, no clock runs for it: the bot plays its placement, roll, whole turn, robber, victim, and free roads, and its discards, half a second after each arrives. It declines an offer made to the absent seat half a second after the offer arrives instead of letting it expire, and proposes none. A discard window that a present seat also owes keeps its clock for that seat. Only the player's own choice ends the absence: the page's **Join again** button, or opening the invite link (a page load). Those sockets carry a join marker, and so does each retry of one that has not opened. A reconnect after an open socket drops does not carry it, and the room closes it for inactivity instead of handing the seat back. The bot then stops, and the decision the seat owes starts a fresh clock. The page never reconnects on its own after an inactivity close. A won game still lists its absent seats.

## What a bot does

| Decision           | Behaviour                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Initial placement  | Picks the settlement spot with the best production, resource variety, and port access, then a road toward the next good spot.       |
| Before the roll    | Rolls. Plays a Knight first only when the robber is blocking one of its own hexes.                                                  |
| Saving             | Works toward whichever of a settlement, city, or road is fewest cards away, otherwise a development card.                           |
| Building           | Cities first, then settlements, then roads that lead somewhere useful.                                                              |
| Development cards  | Buys one when it does not set back what it is saving for. Plays Knight, Road Building, Year of Plenty, and Monopoly when they help. |
| Bank and ports     | Trades away only spare cards for cards it needs, so it never undoes its own trade and always ends its turn.                         |
| Discards           | Discards exactly the required number, taking from what it holds most of.                                                            |
| Robber             | Blocks the hex that costs opponents the most, leaning toward the leader. Never blocks its own buildings.                            |
| Stealing           | Steals from the player holding the most cards.                                                                                      |
| Trades with people | Declines every offer and never proposes one.                                                                                        |

## Known limits

These are measured over 120 bot-only test games unless marked otherwise.

- **It hoards.** About 18% of its turns end with more than seven cards in hand, so a seven often costs it half its hand. Hands of 16 to 19 cards happened.
- **It never trades with people.** This is deliberate for milestone eight. A player who offers the bot a fair trade will be declined.
- **It does not chase Longest Road or Largest Army.** Roads and Knights are played for their direct use, not for the awards.
- **It has no memory.** Each move is chosen from the current view alone. It does not track which cards were stolen or traded.
- **It is predictable.** The same view always gives the same move. A human who studies it could exploit it.
- **It uses the bank a lot.** Up to 22 bank trades in a three-seat game and 46 in a four-seat game.
- **Seat order is not balanced (measured, not analysed).** In four-seat bot-only games seat D won 20 of 60 and seat B won 11.
- **Strength against people is not measured.** Bot-only games show only that it finishes games legally: three-seat games took 40 to 132 turns and four-seat games 54 to 134.

## Future work

Milestone nine needs a bot that is a fair opponent. These are the known gaps to close.

- **Trade judgment.** Accept fair offers and propose its own. Planned for milestone nine, bot opponents.
- **Seven risk.** Spend or trade down before ending a turn above seven cards.
- **Award play.** Plan for Longest Road and Largest Army.
- **Card tracking.** Remember what opponents have revealed through trades, steals, and Monopoly.
- **Variety.** Small seeded randomness among near-equal moves, so it is less predictable.

## Changing the bot

Every tunable number lives in [`packages/bots/src/weights.ts`](../packages/bots/src/weights.ts). Unit tests in `packages/bots/src/decide.test.ts` cover each decision. `apps/server/src/durable-objects/game-room/bot-game.test.ts` plays whole three- and four-seat games through the room code and fails on any rejected move or a game that runs past 400 turns. It also plays games where no seat ever acts, so every seat goes absent at its first placement and the bot alone reaches a winner. `clock.test.ts` covers absence, the stand-in moves, and rejoining. Update this page when behaviour or measured limits change.
