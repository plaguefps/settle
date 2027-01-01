# Settle roadmap

The goal is Settle, a free browser-based alternative to Settlers of Catan for three or four players. These ten milestones are in implementation order.

Progress describes the rewrite on `effect-rewrite`. Milestones one through five are complete and were independently verified within their stated scope. Milestones six through nine run private rooms on the local worker. Milestone ten is next. A cloud deploy is the final step of milestone ten, the last one.

Milestones one through five were built and verified on a local hot-seat mode, in which one browser ran every seat. Milestone seven removed that mode, and rooms are now the only way to play. The sections for those milestones record what was verified at the time. Controls that existed only in hot-seat are gone: Restart, the seat-count selector, New board, and the artwork gallery. The same rule journeys now run in rooms.

## Progress at a glance

| Order | Milestone                 | Finish line                                                                                | Current progress                                                                                            |
| ----- | ------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1     | Initial placement         | Three or four local seats complete both rounds of legal starting placement.                | Complete and verified.                                                                                      |
| 2     | Normal turn loop          | Players roll, collect resources, build, upgrade cities, and end turns.                     | Complete and verified.                                                                                      |
| 3     | Seven and robber          | Discards, robber movement, blocked production, and stealing work.                          | Complete and verified.                                                                                      |
| 4     | Trading                   | Bank, port, and player trades work through usable controls.                                | Complete and verified for local play.                                                                       |
| 5     | Complete base-game rules  | Development cards, awards, scoring, and victory complete a rules-correct local game.       | Complete and independently verified for local play.                                                         |
| 6     | Private online games      | Friends join a private room and complete a game from separate browsers.                    | Playable on the local worker. Not deployed. Absent players are milestone eight.                             |
| 7     | Reliability and usability | Games survive refreshes and reconnects, and stale or invalid actions cannot corrupt state. | Complete on the local worker. Rooms are the only way to play.                                               |
| 8     | Bots and absent players   | Every decision has a clock, a bot takes over an absent seat, and the player can rejoin.    | Complete on the local worker. Every decision has a clock, and absent seats are played by a bot.             |
| 9     | Bot opponents             | A player can add bots to a room on purpose, so one person can play a full game alone.      | Complete on the local worker. One person can play a full game against bots that trade and are hard to beat. |
| 10    | Release polish            | Onboarding, presentation, accessibility, and deployment meet the release quality bar.      | Board artwork and rendering exist. Release work is not complete.                                            |

## 1. Initial placement

### Finish line

Three or four fixed local seats place two settlements and two roads each in forward, then reverse seat order. The engine enforces the distance rule and requires each road to touch the settlement just placed. Second settlements grant their adjacent resources immediately. The interface shows ownership, supplies, resources, and an atomic handoff to normal turns.

### Current progress

Complete. Keyboard, mouse, and touch placement are verified. Restart preserves the board and seat count. Changing the count resets setup. New board generates the next seeded layout. Captured attempts prevent stale input from placing extra pieces or granting resources twice.

The work landed in these PRs:

- [191](https://github.com/PlagueFPS/settle/pull/191) adds the headless setup engine and rule tests.
- [192](https://github.com/PlagueFPS/settle/pull/192) shares building artwork between the gallery and board textures.
- [193](https://github.com/PlagueFPS/settle/pull/193) adds retained pieces and native board input.
- [194](https://github.com/PlagueFPS/settle/pull/194) completes the accessible setup interface.
- [195](https://github.com/PlagueFPS/settle/pull/195) adds the [control skill and feature map](../.agents/skills/verify-settle/SKILL.md).

Independent verification and final merged-code checks passed. Setup hands off to seat A awaiting roll. Reload starts a fresh session.

## 2. Normal turn loop

### Finish line

After setup, players can roll dice, receive production, spend resources on legal roads and settlements, upgrade settlements to cities, and end their turns. The engine enforces action timing, costs, connectivity, finite piece supplies, and resource-bank shortages. The interface shows the active player, hand, costs, available actions, and a readable action log.

### Current progress

Complete within this milestone's scope. Local play supports dice, production, legal purchases, city upgrades, bank and supplies, and end turn. Seven resolution is implemented under milestone three.

The implementation is split across [PR 197](https://github.com/PlagueFPS/settle/pull/197), [PR 198](https://github.com/PlagueFPS/settle/pull/198), [PR 199](https://github.com/PlagueFPS/settle/pull/199), [PR 200](https://github.com/PlagueFPS/settle/pull/200), and [PR 201](https://github.com/PlagueFPS/settle/pull/201). The [control skill](../.agents/skills/verify-settle/features/normal-turns.md) covers normal turns and the seven boundary.

Independent public browser verification exercised setup handoff, production, turn rotation, road purchases, a city upgrade with a returned settlement, seven, and restart. Deterministic engine, Story, Scene, and renderer fixtures also verify settlement purchases, doubled city production, shortages, retained city sprites, and stale input. A public settlement purchase was not observed before seven interrupted that journey.

## 3. Seven and robber

### Finish line

A roll of seven collects required discards, then lets the active player move the robber and steal from an eligible opponent. The robber blocks production on its hex. The interface clearly identifies whose decision is pending and handles cases with no eligible victim or no cards to steal.

### Current progress

Complete. Local play resolved ordered discards (milestone eight replaced them with simultaneous discards), live movement, explicit adjacent victims, empty hands, weighted theft, and bounded failure retries. Browser controls share captured engine attempts with native canvas targets. Resolution returns to building and end turn with the original seven, without another roll.

[PR 202](https://github.com/PlagueFPS/settle/pull/202) adds live robber position and blocked production. [PR 203](https://github.com/PlagueFPS/settle/pull/203) completes seven resolution and updates the [control skill](../.agents/skills/verify-settle/features/normal-turns.md).

Independent engine and browser verification passed. Recorded public play exercised a natural seven, robber movement, victim choice, one-card theft, and the next turn. The author also recorded a required discard through public inputs. Deterministic tests separately verify empty victims, no opponents, multiple discard obligations, weighted draw indices, entropy failures, retry limits, and stale requests. Subsequent blocked production was not observed in the public seven journeys and has separate engine and renderer fixture proof.

## 4. Trading

### Finish line

Players can trade with the bank at the standard rate, use ports they own at the appropriate rate, and exchange resources through player offers and responses. Offers can be declined, countered, or cancelled. Acceptance validates current resources and turn restrictions and transfers cards atomically.

### Current progress

Complete and independently verified for local play. Local bank and owned-port exchanges are available during actions, including after seven resolution. The engine derives 4:1, 3:1, and matching outgoing-resource 2:1 rates from owned endpoint settlements or cities. Exchanges are atomic and use captured attempts. Player proposals, counters, explicit acceptance, decline, and cancellation use native controls. Only acceptance transfers cards. Negotiation suppresses ordinary actions until acceptance or close. Captured tokens reject stale responses.

[PR 205](https://github.com/PlagueFPS/settle/pull/205) implements bank and port exchanges. [PR 206](https://github.com/PlagueFPS/settle/pull/206) adds bilateral negotiation. Independent public browser verification recorded all three maritime rates, repeated exchanges, and three-seat and four-seat negotiation. It verified counter replacement, exact transfers with an unchanged bank, keyboard decline, cancellation, reset during an offer, mobile layout, and subsequent construction. Engine, Story, and Scene fixtures separately cover scarcity, malformed terms, stale responses, and revision limits. A public maritime payment after negotiation was not observed because the recorded hands lacked sufficient matching cards. Maritime execution has separate public proof and engine and Scene coverage.

## 5. Complete base-game rules

### Finish line

A local game includes the development deck, all card effects and timing restrictions, Longest Road, Largest Army, visible and hidden victory points, and victory at ten points on the winning player's turn. Award ties, road branches and loops, and interruptions by opposing buildings are handled correctly. Players can complete a full rules-correct base game.

### Current progress

Complete and independently verified for local play. The once-shuffled development deck supports purchases, deliberate active-seat hand reveal, Knight, Road Building, Year of Plenty, Monopoly, and hidden victory-point cards. Bought action cards wait until a later turn, and only one action card can be played per turn. Effects preserve before-roll or actual after-roll timing. Longest Road and Largest Army contribute public points alongside buildings. Hidden points count toward immediate victory at ten or more on the winner's own turn. Terminal state focuses the winner announcement and removes game actions while preserving board inspection and setup reset controls.

[PR 207](https://github.com/PlagueFPS/settle/pull/207) implements construction scoring, Longest Road, and victory. [PR 208](https://github.com/PlagueFPS/settle/pull/208) preserves turn ownership across effects. [PR 209](https://github.com/PlagueFPS/settle/pull/209) completes the development engine and guarded deck startup. [PR 210](https://github.com/PlagueFPS/settle/pull/210) adds browser card controls and native free-road input.

An independently audited, uninterrupted three-seat public game at `011f41f777d2e31cc688f3c008212f63fa21fdf1` reached Seat A's own-turn victory on turn 64. Three cities, one settlement, Longest Road, and one hidden victory point totaled ten. The [full-game acceptance map](../.agents/skills/verify-settle/features/full-game.md) records the evidence boundaries and a rerunnable setup-to-ten journey. Earlier public journeys also observed both Road Building stages, four-seat purchases, and all maritime rates. Deterministic suites separately cover Year of Plenty, Monopoly, Largest Army, award ties and road cuts, rare timing, shortages, entropy failures, and revision bounds. This acceptance does not establish formal correctness or exhaustive browser, device, or accessibility coverage.

## 6. Private online games

### Finish line

Friends can create a private room, join through an invite link, take guest seats, and complete a game from separate browsers. The server owns authoritative state and randomness. Per-player views protect hidden information. Saved room state, reconnect snapshots, and duplicate or stale command handling keep clients consistent.

### Current progress

A `GameRoom` Durable Object owns each room's state, randomness, and every action, and stores one versioned record per accepted transition. Each socket receives only its own seat's view: its own hand and development cards, and counts for everyone else. A player creates a room at `/`, shares the `/r/<code>` invite link, and starts once seats A to C or A to D are taken. In the lobby the host can remove a player, who then needs the invite link to return. A joiner always gets the lowest free seat, so the roster cannot hold a gap. Seats are guest seats held by an HttpOnly per-room cookie that stays valid for the whole game, so reloading or reconnecting returns to the same seat. The client reconnects with backoff and drops stale or duplicate views; the room rejects stale and other seats' commands.

Not yet done: a Cloudflare deploy. Everything is proven only on local workerd, and the first deploy is the final step of milestone ten. Turn timers and absent players are not handled. Milestone eight lets a bot take an absent seat while its player can always rejoin.

## 7. Reliability and usability

### Finish line

Players can refresh or reconnect without losing a match or exposing hidden information. Invalid and outdated actions cannot corrupt state. Pending decisions, errors, and recovery paths are understandable.

Responsive layout, named browsers and devices, and whole-game accessibility moved to milestone ten. The controls they would test are provisional and will be rebuilt there.

### Current progress

Complete on the local worker. Refresh and reconnect return a player to the same seat and view, and the room rejects stale, duplicate, and other seats' actions. Both were verified in milestone six.

Local hot-seat is removed. The browser holds only its own seat's view and never runs engine rules. Before the removal, every hot-seat test and browser journey was ported to rooms, and rooms gained the two things hot-seat did that they lacked. Keyboard focus follows a card choice and its cancel, and moves to a decision the room hands a seat. The log names bank exchanges, card purchases without the card, played cards, and whether an offer was accepted, declined, or cancelled. `apps/web/test/verify-rooms.mjs` drives setup by keyboard, mouse, and touch, a three-seat game to a win, and a focus and log journey.

The work landed in these PRs:

- [221](https://github.com/PlagueFPS/settle/pull/221) ports hot-seat tests and journeys to rooms.
- [222](https://github.com/PlagueFPS/settle/pull/222) adds room focus and the room log.
- [223](https://github.com/PlagueFPS/settle/pull/223) removes hot-seat and the gallery.
- [226](https://github.com/PlagueFPS/settle/pull/226) always lists a player's own development hand in their browser, since no screen is shared.
- [227](https://github.com/PlagueFPS/settle/pull/227) rebuilds the five formal checkers on the room path. Session and request models now describe the room and the client's view handling. Each checker breaks its model and real source in a throwaway copy and requires a failure.

Known limits:

- A player removed from the lobby while offline is not told.
- The formal models assume each room event finishes before the next begins. No test fails if that guarantee is lost; the deploy step should confirm it.

## 8. Bots and absent players

### Finish line

A game in progress never stalls or ends because a player left while another player is still connected. When nobody is connected the game pauses, and the room is deleted after an hour; milestone nine added that. Every decision a seat owes has a clock that the room keeps. When a clock runs out, the room acts for that seat. It rolls, cancels the offer, or lets a bot decide. The player can rejoin at any time and take the seat back. A bot receives only its own seat's view, exactly as a browser does, and never reads another seat's hand or the deck. The bot plays legal, sensible games through every decision a seat can owe: placement, rolling, building, discards, the robber, development cards, and trade responses.

The clocks first agreed for this milestone apply to every player. The turn and trade clocks changed later; **Current progress** below has today's values.

| Decision                                                  | Clock                                                                                                                   | When it runs out                            |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| A seat's initial placement                                | 3 minutes                                                                                                               | The bot places for that seat.               |
| Before the roll                                           | 10 seconds                                                                                                              | The room rolls.                             |
| The turn after rolling                                    | 1 minute. Each action the seat chooses adds 15 seconds, up to 1 minute 30 seconds. Per-action amounts may change later. | The room ends the turn.                     |
| Moving the robber, choosing a victim, or a card's choices | 10 seconds each                                                                                                         | The bot chooses.                            |
| A trade offer or counter                                  | 10 seconds, fresh for each new offer or counter                                                                         | The offer is cancelled.                     |
| A discard                                                 | 15 seconds, one shared window; every seat that owes a discard discards at once                                          | The bot discards for each seat still owing. |

The turn clock pauses while any seat discards. It keeps running during a trade offer, and offers add no time, so offers cannot stretch a turn. If the turn clock runs out while an offer is open, the offer is cancelled.

When a turn clock runs out, the room ends the turn. A player who does nothing for a whole placement turn, or for two of their turns in a row once play has begun, counts as absent; milestone nine changed the second part from one turn. The room disconnects that player's browser for inactivity, and the browser does not reconnect on its own. While another player is connected, the bot then plays the seat's later decisions as soon as they arrive. The player takes the seat back by joining again, and picks up wherever the bot left off. Each browser shows a plain text countdown for the decision in front of it.

A bot acts as soon as it holds a decision, after a short pause of about 500 milliseconds so players can follow and later animations can finish. In this milestone a bot declines every trade offer and proposes none.

### Current progress

Complete on the local worker. After a seven, every seat that owes a discard now discards at the same time, in any order, as in the real rule; the robber moves after the last discard. `packages/bots` holds the heuristic decision core: `decide` takes one seat's own view and returns an attempt the engine projected for that seat, or none. It covers placement, rolling, building, bank trades, every development card, discards, the robber, and victims; it declines every trade offer and never proposes one. Bot-only three- and four-seat games driven through the room functions reach a winner with no rejected attempt.

Rooms now keep a clock for every decision a seat owes. The values are the operator's, in one config (`apps/server/src/durable-objects/game-room/clock.ts`):

| Decision                                                  | Clock                                                                                                                                                               | On expiry                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| A seat's initial placement turn (its settlement and road) | 180 s                                                                                                                                                               | The bot places both pieces.                  |
| Before the roll                                           | 10 s                                                                                                                                                                | The room submits the seat's projected roll.  |
| Turn after rolling                                        | The host's turn timer, 60 s unless changed; each action that seat chooses (build, buy, card play, bank trade, acceptance) adds 15 s, capped at 30 s above the timer | The room ends the turn.                      |
| Moving the robber, choosing a victim, each free road      | 10 s each                                                                                                                                                           | The bot makes that choice.                   |
| A trade offer                                             | 15 s, fresh for each new offer; a counter leaves it running, and it ends with the turn                                                                              | The offer is cancelled.                      |
| A discard window                                          | 15 s, one shared window                                                                                                                                             | The bot discards for every seat still owing. |

The turn clock pauses during a discard window and while a robber, victim, or free-road clock runs. It keeps running during a trade offer; if it runs out with an offer open, the offer is cancelled and the turn ends. Year of Plenty and Monopoly have no separate choice in the engine, so they run on the turn clock. When a turn clock runs out, the room makes no other move, so the player's cards stay in their hand. No clock runs in the lobby or after a win. The bot [pauses before each move](bots.md#how-long-a-bot-waits) when it plays out a placement or a turn, reading the seat's view again after each pause. Deadlines live in the stored room and the Durable Object alarm, so they survive sleep and restarts; rooms stored before clocks get fresh clocks when they load. Every seat's view carries the public clocks, and the page shows a plain text countdown. A worker-only environment setting, `SETTLE_CLOCK_SCALE`, shortens every clock for local journeys.

A seat becomes absent when its placement clock runs out with nothing done in that turn, or its turn clock with nothing done in that turn or the one before. The room closes its sockets with close code 4002 (`inactive`), refuses its moves, and lists it as absent in every seat's view. While it is absent no clock runs for it. As long as some player is connected, the bot plays every decision it owes after [a short pause](bots.md#how-long-a-bot-waits), including discards in a seven's window, and declines an offer made to it three quarters of a second after the offer arrives. The page shows `Disconnected for inactivity.` with **Join again** and never reconnects on its own; an ordinary drop still reconnects with backoff. Only a socket the player chose to open takes the seat back: the client adds a join marker (`?join=1`) to the first socket after a page load and to **Join again**, and to each retry of either until a marked socket opens. A reconnect after an open socket drops never carries it. The marker carries no authority; the seat cookie still names the seat. A marked socket with the seat's cookie, through **Join again** or by opening the invite link, ends the absence at once: the bot stops and the decision the seat owes starts a fresh clock. An absent seat's unmarked socket is closed with 4002 right after the upgrade, so a tab that lost its network while the seat went absent lands on `Disconnected for inactivity.` when the network returns, and no seat sees it join again until its player presses **Join again**. Roll, robber, victim, free-road, trade, and discard clocks never mark absence. Stored layout 5 holds absent seats; older rooms load with none.

Clock-only three- and four-seat games, where every seat goes absent at its first placement, reach a winner through the room's functions with no rejected move. Those tests have no sockets; a real room pauses once nobody is connected. The `clocks` browser journey shows an idle seat placed, rolled, and played for, then disconnected as absent, an expired offer, and an expired discard window. The `absent` journey shows an idle seat disconnected for inactivity and staying off, the bot declining an offer to it and rolling for it well inside the clocks it would otherwise wait for, and the seat joining again and playing its own turn on a normal clock.

[PR 229](https://github.com/PlagueFPS/settle/pull/229) adds the bot decision core. [PR 230](https://github.com/PlagueFPS/settle/pull/230) makes discards simultaneous. [PR 231](https://github.com/PlagueFPS/settle/pull/231) adds decision clocks. [PR 232](https://github.com/PlagueFPS/settle/pull/232) adds absent seats, the inactivity disconnect, and rejoining.

## 9. Bot opponents

### Finish line

A player can fill empty seats with bots on purpose, so one person can play a complete game alone, and friends can play with fewer than three people. Bots play well enough to be a fair challenge. They judge offers, accept fair trades, and propose their own. They see only their own seat's view, exactly as in milestone eight.

A game waits for its players. When no player is connected, in a solo game or any other, it pauses, and the room stays open for one hour before it is deleted. A player who returns within the hour continues where the game stopped.

### Current progress

Complete on the local worker. The host can fill free lobby seats with bots and remove them again, and one player with two or three bots can play a whole game on the local worker. A chosen bot holds its seat for the whole game, has no clock, is never absent, and moves [a short pause](bots.md#how-long-a-bot-waits) after each decision arrives. Nobody can join a full lobby or a running game, and no seat, a player's or a bot's, can be removed once the game starts. The room stores who holds each seat, a player or a bot, in one list; rooms stored before bots load with players only. Every seat's view lists the bot seats.

Games of one player against two and three bots reach a winner through the room functions with no rejected move. The `solo` browser journey plays one tab against two bots to a winner, with real input, without the tab ever being disconnected.

A room with nobody connected is paused. It stores when its last player's connection ended, in every phase. Until a player connects again no clock runs out and no bot moves; then each clock continues with exactly the time it had left. Being disconnected for inactivity pauses a game in the same way when no other player is connected, and **Join again** continues it. After an hour the Durable Object's alarm deletes the room, in the lobby, during a game, or after one, and the invite link says the room does not exist. This replaces milestone eight's rule that the bots play on once every player has left. The `pause` browser journey closes the only tab during a bot's turn and on the player's own clock and returns to the same view each time. The `delete` journey shows local workerd deleting an empty lobby and keeping one whose host is connected.

A room whose connections end without the room hearing of it, as a restart may cause, is found empty at its next alarm. A lobby or a finished game has no alarm while a player is connected, so it stays stored if nobody opens it again.

A turn that runs out now ends without the bot spending the player's cards, and a player is disconnected only after doing nothing for two of their turns in a row, or for one whole placement turn. Any action counts as being there, even one on another seat's turn. Before, one slow turn was enough.

Bots the host added judge offers, accept fair ones and make their own, at most one to each seat in a turn. An offer to a player runs the usual clock and stands out in that player's turn panel. A stand-in for an absent player still declines every offer and makes none. In bot-only games trading makes a bot much stronger and games shorter. The `solo` journey answers bots' offers and gets one of the player's own accepted.

The game screen was made readable and playable, with pieces placed on the board, one trade builder and a plain log, so that a person can finish a game and judge the bots.

Bots plan by how soon their income pays for something and how many points it brings. They take a win when the turn allows one, play for Longest Road and Largest Army, spend down before a seven, and aim the robber at whoever is closest to winning. They pick at random among moves about equally good, so two games on one board differ. Among three and four seats, one such bot beside the earlier ones won 55% and 53% of 1,200 games each, where an even share is 33% and 25%.

One person played a whole game against these bots, finished with the fewest points, and judged them strong enough to keep as they are. That is one game, not a measurement. [Bots](bots.md) lists the measurements, the limits and the planned improvements.

## 10. Release polish

### Finish line

New players can understand how to join and play without developer help. Onboarding, rule guidance, sound, and purposeful animation support the finished game. Keyboard, touch, responsive layouts, and accessibility, including screen readers, work across the complete game on named browsers and devices. Production deployment and monitoring are verified. Final browser and device checks confirm the release works outside the development environment.

### Current progress

The home page, lobby and game share one look. In the game the table is seen from your own chair: the players sit round the board, and their cards, points, spare pieces and awards stay in sight. The lobby shows no board. It gathers the players and bots, and the host chooses the points to win, the turn timer, the card limit, the friendly robber and whether the bank's cards are hidden. The game has terrain and building artwork and a pure SVG rendered board. It has no completed onboarding, sound experience, or verified production deployment. Another seat's action clears a trade or a card choice that is being filled in. Layout is checked only at 390px and 360px in the setup journey, all browser proof is from Chromium, and whole-game accessibility is not verified. Absent players are handled in milestone eight. The first Cloudflare deploy is this milestone's final step. The existing production bundle-size warning remains.

## Scope beyond these milestones

Accounts have begun: the server can keep them, but nobody can sign in yet, and guests play without one. Public matchmaking, rankings, profiles, spectators, chat, advanced replays, expansions, and house rules beyond the host's lobby settings remain deferred. They are not requirements for the first complete private base game.
