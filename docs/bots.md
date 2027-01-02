# Bots

This page says what Settle's bot does, what it does not do, and where it is going. It describes expected behaviour for players and contributors. The [bots package README](../packages/bots/README.md) gives its API, [`weights.ts`](../packages/bots/src/weights.ts) holds every weight, and the [roadmap](roadmap.md) tracks progress.

## Purpose

Bots have two jobs, built in two milestones.

- **Stand-in for an absent player (milestone eight).** A bot keeps a game moving when a player is away and another player is still there. It aims to play legal, sensible games so that the absent player's seat is not wrecked and nobody else is handed a win. It is not meant to be strong.
- **Opponent chosen on purpose (milestone nine, complete).** The host adds bots to a room so one person can play a complete game alone. The bots in those seats trade. Otherwise they play as the stand-in does. The one person who has played them so far lost, and asked for them to stay this strong.

## What a bot sees

A bot sees exactly what that seat's browser would see, and nothing more:

- its own resources and development cards;
- the public board, buildings, robber, and the rules the host chose;
- the bank's counts, unless the host hid them. Then it knows only how thick each pile looks, and plays as if the other seats' cards were an even mix of resources;
- for every other seat, only public facts: card counts, development card counts, points, and remaining pieces;
- how many development cards are left, unless the host hid the bank's cards.

It never sees another seat's hand, another seat's development cards, or the order of the deck. Tests check that the bot cannot be handed the full game.

Every move it makes is one the rules engine listed as legal for that seat. It puts together only two things itself: the cards of a discard and the cards of a trade offer, both from its own hand.

## When a bot plays

A bot plays a seat in two cases: the host gave it the seat in the lobby, or the seat's player went idle.

In both cases it plays only while some player is connected. When the last player leaves, the game pauses and the bots wait; see [when nobody is connected](#when-nobody-is-connected).

### Bots the host adds

In the lobby the host sees **Seat a bot** on the next empty chair. Each press gives the lowest free seat to a bot, and every player sees `Blue bot`. The × beside it frees it again. A bot counts toward the three or four seats a game needs, so one player and two bots can start.

- A bot keeps its seat for the whole game. Nobody can join into it, and a room whose last seats are bots is full until the host removes one.
- No clock runs for it. It [pauses before each move](#how-long-a-bot-waits), so players can follow.
- It is never absent and never away. Its place at the table is marked `Bot`.
- Its moves appear in the log like any other seat's. The wording for moves the room made because a player ran out of time is kept for players.
- It plays as described below. Unlike a stand-in, it [trades](#trading).

Bots can be added or removed only before the game starts, and only by the host. Once a game runs nobody can join it, and no seat, a player's or a bot's, can be removed.

### How long a bot waits

A bot pauses before each move, longer for one that a person would think about. The pause starts when the decision arrives.

| Move                                                                                                                                     | Pause                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Rolling, ending the turn, answering an offer                                                                                             | 0.75 s                                                                              |
| Placing, building, buying or playing a card, trading with the bank, offering a trade, discarding, the robber, the victim, each free road | 1.5 s                                                                               |
| Confirming or closing its own offer                                                                                                      | 5.75 s after it made the offer, or 0.75 s after an answer that comes later than 5 s |

When several bots owe an answer to the same offer, or a discard, they move one after another, each after its own pause. The first piece the bot places when a player's placement clock runs out goes at once.

### When a player's clock runs out

The clocks, the takeover, and rejoining are set out under milestone eight in the [roadmap](roadmap.md). In short:

- the bot makes only the decision whose clock ran out, or plays out a placement whose clock ran out;
- a turn that runs out simply ends, and the player keeps their cards and their seat;
- a player who does nothing for a whole placement turn, or for two of their turns in a row once play has begun, becomes absent: the room disconnects them for inactivity, and, while another player is connected, the bot plays every later decision that seat owes as soon as it arrives;
- the bot [pauses before each move](#how-long-a-bot-waits), so players can follow;
- the player takes the seat back by joining again and continues from wherever the bot left off, with normal clocks.

**Status.** Rooms keep a clock for every decision a seat owes, and the bot plays when one runs out:

| Decision                                             | Clock                                                                                                                                                    | When it runs out                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| A seat's initial placement turn                      | 180 s                                                                                                                                                    | The bot places the settlement and the road.         |
| Before the roll                                      | 10 s                                                                                                                                                     | The room rolls for the seat.                        |
| The turn after the roll                              | The host's turn timer, usually 60 s; each action that seat chooses (build, buy, card play, bank trade, acceptance) adds 15 s, up to 30 s above the timer | The room ends the turn.                             |
| Moving the robber, choosing a victim, each free road | 10 s each                                                                                                                                                | The bot makes that choice.                          |
| A trade offer                                        | 15 s, fresh for each new offer; a counter leaves it running, and it ends with the turn                                                                   | The offer is cancelled; the bot does not answer it. |
| A discard window                                     | 15 s, shared by every owing seat                                                                                                                         | The bot discards for every seat still owing.        |

The turn clock pauses during a discard window and while a robber, victim, or free-road clock runs, but not during a trade offer, and offers add no time. Year of Plenty and Monopoly are chosen as the card is played, so they run on the turn clock. When playing out a placement, the bot [pauses](#how-long-a-bot-waits) between moves and reads the seat's view again after each wait, so a move the player makes meanwhile counts. Deadlines are kept by the room and survive it sleeping or restarting. Every seat sees every clock as a countdown.

**Absent seats.** A seat becomes absent when its placement clock runs out and its player did nothing in that turn, or when its turn clock runs out and they did nothing in that turn or the one before. The room counts, for each player, the turns that began since they last sent an action. Any action starts the count again: on their own turn or another's, accepted or refused, or sent just after a clock ran out. So a player who acts but is too slow is never disconnected, however often their turn runs out. The room closes every socket of an absent seat with close code 4002 (`inactive`), refuses any move from it, and lists it as absent in every seat's view. While a seat is absent, no clock runs for it. As long as some player is connected, the bot plays its placement, roll, whole turn, robber, victim, and free roads, and its discards, each after [its usual pause](#how-long-a-bot-waits). It declines an offer made to the absent seat three quarters of a second after the offer arrives instead of letting it expire, and proposes none, so nobody returns to find their cards traded. A discard window that a present seat also owes keeps its clock for that seat. Only the player's own choice ends the absence: the page's **Join again** button, or opening the invite link (a page load). Those sockets carry a join marker, and so does each retry of one that has not opened. A reconnect after an open socket drops does not carry it, and the room closes it for inactivity instead of handing the seat back. The bot then stops, and the decision the seat owes starts a fresh clock. The page never reconnects on its own after an inactivity close. A won game still lists its absent seats.

### When nobody is connected

The game pauses when the last player's connection ends, whether they closed the tab, lost the network, or were disconnected for inactivity. A bot seat does not count as a player, and neither does a player who is away. Moves already due at that moment are made first. After that no clock runs out and no bot moves.

The room stays open for one hour. When a player connects again, the game continues where it stopped, and every clock has exactly the time it had left. A player disconnected for inactivity continues with **Join again** or the invite link, on a fresh clock. A page of theirs that reconnects on its own does not continue the game.

After an hour with nobody connected the room is deleted. This holds for a lobby, a running game, and a finished game. The invite link then says the room does not exist.

## What a bot does

A bot plans by time. For each thing it could build or buy, it works out how many rounds its own income, its ports and the bank need to pay for it, and what it is worth in points. A settlement or a city is worth its point and the faster income it brings. The plan that brings the most points a round is the one it saves for. The same sum tells it what any hand of cards is worth, and that one number decides its discards, its bank trades, its cards and its trades with seats.

| Decision          | Behaviour                                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial placement | Picks the spot whose income, with the settlement it already has, would make points fastest. So its two settlements work together. The road goes toward the best next spot.                                                                                          |
| Winning           | Looks first for a win this turn: buildings, Longest Road and Largest Army together, paid from its hand with bank trades and at most one development card. It starts such a run only when its cards and the bank can finish it.                                      |
| Before the roll   | Rolls. Plays a Knight first only when that wins, or when the robber is blocking one of its own hexes.                                                                                                                                                               |
| Saving            | Works toward the settlement, city, development card or Longest Road that brings the most points a round.                                                                                                                                                            |
| Building          | Buys what it saves for. Buys something else first when that is worth more than the delay.                                                                                                                                                                           |
| Awards            | Builds roads for Longest Road when one or two would take it. Development cards are worth more to it the fewer Knights it lacks for Largest Army. An award counts for more when a rival loses it. Rivals' roads and Knights move both targets.                       |
| Development cards | Plays a Knight when the robber blocks it, Year of Plenty or Monopoly when it pays for its plan or brings four cards or more, and Road Building when it has a road to build. Otherwise it plays a Knight when it has one.                                            |
| Bank and ports    | Trades spare cards for cards its plan needs, once the bank can make up all that is missing. Every trade leaves it fewer cards, so its turn always ends.                                                                                                             |
| Sevens            | With more cards than the card limit it spends or trades down when that costs less than a seven would.                                                                                                                                                               |
| Discards          | Discards exactly the required number, always the card its plans miss least. What it is saving for goes last.                                                                                                                                                        |
| Robber            | Blocks the hex that costs its rivals the most, and counts a rival for more the closer it is to winning. Keeps off its own buildings while any other hex is open. Under the friendly robber, only hexes with no seat below 3 points are open to it.                  |
| Stealing          | Steals from the seat closest to winning, leaning toward one that makes a card its plan lacks. Never from an empty hand while another seat holds cards.                                                                                                              |
| Trades with seats | A bot the host added judges offers and makes its own; see [trading](#trading). A stand-in declines every offer and makes none.                                                                                                                                      |
| Variety           | When several moves are about equally good, it picks one at random: where to place, where a road goes, where the robber goes, whom to steal from and whom to ask for a trade. The others score almost as well as the best by its own sums. It never passes up a win. |

### Trading

Only a bot the host added trades. It trades with players and with other bots by the same rules.

**Answering.** Three quarters of a second after an offer arrives, the bot accepts it or declines it. It never counters. It accepts when all of these hold:

- it holds the cards asked for;
- the trade leaves its hand worth more to it than before, by the sum described above. The plan it saves for counts most, its other plans count a little, and so does every spare card;
- it gives at most one card more than it gets;
- the other seat still needs more than 2 points to win by what it shows: fewer than 8 points in a game to 10.

Every trade it accepts must raise the worth of its hand. So nobody can drain it with a run of small trades.

**Offering.** On its own turn, after it has built and bought what it can and before it goes to the bank, the bot may make offers.

- It offers only when one or two cards are missing for what it is saving for. It asks for one of those.
- It gives spare cards only: two for one when it can and the bank would ask for more, otherwise one for one.
- It needs one seat that may agree: one that holds at least one card and has a building on a hex that makes the wanted resource. It picks the terms by the likeliest such seat, and among terms about equally good it picks at random. It does not know whether anyone holds that card, so a player may be asked for a card they do not have.
- The offer is open to the whole table, so every seat sees it and may answer. The bot makes at most one in a turn, whatever the answers were. The offer runs the usual 15 second clock, and the bot plays on after the answer or the expiry.
- It gives players time to answer. It decides on the answers only once the offer has been open for five seconds, and acts three quarters of a second later, even when every seat answered sooner.
- It makes no offer it would not accept itself, and it never trades with a seat that shows 2 points or fewer short of winning: 8 or more in a game to 10. Such a seat sees an offer meant for the others, but the bot does not close the trade with it.

An offer to you comes over the table from the player who made it and lies on a mat above your hand. It reads, for example, `Orange wants to trade`, with the cards under `You get` and `You give`.

## Known limits

Numbers come from 1,200 bot-only games for each table size, the same games as under [how strong it is](#how-strong-it-is).

- **Strength against people is not measured.** Bot-only games show that this bot beats the one before it. One person has played it, lost, and wanted it kept this strong. One game does not show how often people win.
- **It does not look ahead.** It judges a move by averages, not by playing out what could follow. It does not see that another seat is about to take a spot or win.
- **It does not defend an award it holds.** It takes Longest Road and Largest Army back, but it does not build ahead to keep them. Building ahead was tried and did not win more games.
- **It sometimes keeps a large hand.** About 2% of its turns end with more than seven cards. It was 12% at a table of three and 9% at a table of four. It keeps them when a trade would cost more than a seven is likely to.
- **It does not bargain.** It never counters, and it does not say why it declines. Its offer has the same terms for every seat.
- **It may ask for a card you do not have.** It knows only what your buildings can make, so some offers can only be countered or declined. Other bots take about one offer in six.
- **A stand-in does not trade.** It declines a fair offer too, because the cards belong to a player who may come back.
- **It has no memory.** Each move is chosen from the current view alone. It does not track which cards were stolen or traded.
- **Its variety is small.** It only chooses among moves about as good as the best one, so most decisions have one answer. Openings do vary: two games at a table of three put some settlement in a different place on 54 of 60 boards.
- **Seat order shows no clear effect.** At a table of three the seats won 442, 393 and 365 games, and at a table of four 319, 311, 272 and 298. The first seat was a little ahead. In another 600 games of each it was behind at a table of three and ahead at a table of four.

## How strong it is

The bot was compared with the one before it, from commit `ea57f19`, over 1,200 games for each case and table size. One seat plays one bot and the others play the other, and the odd seat sits in every position equally often. These games use seeds that no weight was tuned on. Every game had a winner and no move was rejected.

| Wins of the odd seat       | Three seats    | Four seats     |
| -------------------------- | -------------- | -------------- |
| An even share              | 33.3%          | 25.0%          |
| This bot among the old one | 55.2%, +/- 1.4 | 53.1%, +/- 1.4 |
| The old bot among this one | 21.3%, +/- 1.2 | 13.8%, +/- 1.0 |

The figure after each share is its standard error.

Tables where every seat plays this bot look like this:

| Measurement                            | Three seats | Four seats |
| -------------------------------------- | ----------- | ---------- |
| Turns to a win                         | 67.5        | 72.0       |
| Shortest and longest game              | 29 to 130   | 22 to 131  |
| Turns ended with more than seven cards | 2.0%        | 1.8%       |
| Offers accepted in a game              | 13.6        | 21.3       |
| Settlements a winner has               | 2.61        | 2.46       |
| Cities a winner has                    | 1.65        | 1.94       |
| Victory cards a winner has             | 1.62        | 1.63       |
| Games won with Longest Road            | 61.9%       | 52.2%      |
| Games won with Largest Army            | 64.1%       | 50.0%      |

Games between these bots take a few turns more than games between the old ones, which took 63 and 68.

One decision takes 0.45 ms on average, 1.7 ms at the 99th percentile, and took 6.8 ms at most, on a 16 core desktop with nothing else running.

Choosing at random among near-equal moves costs no strength that 3,600 games of each size can show. A bot that always took its best move won 32.3% at a table of three and 24.6% at a table of four, with standard errors of 0.8 and 0.7.

## What trading changed

These are averages over 600 bot-only games for each case and table size. Every game had a winner, no move was rejected, and no card was lost.

| Measurement                             | Three seats, no trades | Three seats, trades | Four seats, no trades | Four seats, trades |
| --------------------------------------- | ---------------------- | ------------------- | --------------------- | ------------------ |
| Turns to a win                          | 73.6                   | 66.1                | 81.2                  | 72.4               |
| Bank trades in a game                   | 15.1                   | 10.7                | 22.2                  | 14.8               |
| Offers made in a game                   | 0                      | 79.7                | 0                     | 120.5              |
| Offers accepted in a game               | 0                      | 13.2                | 0                     | 21.3               |
| Offers one seat gets in another's turn  | 0                      | 0.60                | 0                     | 0.55               |
| Cards given for one card, when accepted | none                   | 1.70                | none                  | 1.70               |

Trading makes a bot stronger when others trade too:

- One bot that does not trade, among bots that do, won 21.3% at a table of three and 16.7% at a table of four. An even share is 33.3% and 25%. The standard error is 1.7 and 1.5 points.
- One bot that trades, among bots that do not, won 34.2% and 23.7%, which is an even share within the standard error of 1.9 and 1.7 points. Nobody accepts its offers, and they cost it nothing.

Run the sweep again with `vpr --filter @settle/server sweep`. It plays 400 games for each case unless `--games` says otherwise. `--rival name=value` seats one bot with another weight among shipped bots, and `--weight name=value` gives that weight to every bot. The options are listed at the top of `apps/server/test/sweep.mjs`. With `--games 600 --workers 14` it took six minutes.

To measure a change to how the bot plays, compare it with the bot of another checkout: `--against` takes that checkout's `packages/bots`, and `--from` picks the seeds. Tune on one range of seeds and confirm on another. With `--games 1200 --workers 14` it took eight minutes.

## Future work

Milestone nine needs a bot that is a fair opponent. These are the known gaps.

- **Games against people.** Find out how often people win, and what they exploit.
- **Bargaining.** Counter an offer that is close to fair, and stop asking a player for a card they have shown they do not hold.
- **Card tracking.** Remember what opponents have revealed through trades, steals, and Monopoly.
- **Other seats' plans.** Notice a spot or an award that another seat is about to take.

## Changing the bot

Every tunable number lives in [`packages/bots/src/weights.ts`](../packages/bots/src/weights.ts). Unit tests in `packages/bots/src/decide.test.ts` and `strength.test.ts` cover each decision. `apps/server/src/durable-objects/game-room/bot-game.test.ts` plays whole three- and four-seat games through the room code and fails on any rejected move or a game that runs past 400 turns. It also plays games of one player against two or three chosen bots, and games where no seat ever acts, so every seat goes absent at its first placement and the bot alone reaches a winner. `bot-trading.test.ts` plays a few whole games in which bots trade and checks that no move is rejected and no card is lost. `clock.test.ts` covers chosen bots and their trades, absence, the stand-in moves, rejoining, and pausing at every kind of deadline. These tests call the room's functions without sockets, so a game there plays on with nobody connected. `tests/e2e/pause.play.test.ts` and `deletion.play.test.ts` cover pausing and deletion in a real room, and `trading.play.test.ts` covers a player trading with bots. After changing a weight, run the sweeps described under [what trading changed](#what-trading-changed). Update this page when behaviour or measured limits change.
