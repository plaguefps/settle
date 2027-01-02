# Settle

Settle is a free, browser-based alternative to Settlers of Catan for three or four players. Friends play a complete game in a private room, each from their own browser, from initial placement through own-turn victory. Bots can fill empty seats, so one person can also play alone. It is not deployed yet.

## Run locally

To run Settle on your machine, install Node.js (22.18+, 24.11+, or 26+), the [Vite+](https://viteplus.dev) `vp` CLI, and `sqld`, the local database server that comes with the [Turso CLI](https://docs.turso.tech/cli/installation). You need no Turso account. Then run:

```sh
vp install --frozen-lockfile
vpr dev
```

Open the URL it prints (`http://localhost:5199` unless that port is taken). See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflows, tests, and architecture details.

## Rooms and seats

Choose **Create a room**. You become the host, and the address becomes the invite link `/r/<code>`. Share it. Each player who opens the link and joins takes the next open seat. The room deals red, blue, orange and white to its seats at random when it is created, so the host has any of them. Before the game starts, the host can choose **Seat a bot** to give the next empty chair to a bot, and can remove a player or a bot. Start once the first three chairs or all four are taken. After that nobody can join, and no player or bot can be removed. To play alone, add two or three bots. Bots play the whole game, answer your trade offers and make their own; [Bots](docs/bots.md) says how they play.

In the lobby the host also sets the rules of the game, and everyone in the room sees them change:

| Setting         | What it does                                                                                                                                                  | Range                       | Usual |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----- |
| Points to win   | The points that win the game.                                                                                                                                 | 3 to 14                     | 10    |
| Turn timer      | The time a turn starts with after the roll. Building, buying, playing a card and making a trade each add 15 seconds, up to 30 seconds above the timer.        | 10 to 240 seconds, in fives | 60    |
| Card limit      | The most cards a player can hold when a seven is rolled without discarding.                                                                                   | 5 to 18                     | 7     |
| Friendly robber | The robber cannot go to a hex beside a settlement or city of a player who shows fewer than 3 points.                                                          | On or off                   | Off   |
| Hide bank cards | Nobody sees how many resource or development cards the bank holds, only how thick each pile is. Cards the bank pays or takes back are still seen by everyone. | On or off                   | Off   |

**Usual rules** puts them all back. The rules are fixed once the game starts.

A seat belongs to the browser that joined. Reloading or reconnecting returns to the same seat. A signed-in player has one seat in a room: when they join from another browser, during a game too, that browser takes their seat over and the first one stops. To play several seats on one machine, open each in a separate browser profile.

Each browser shows only its own resources and development cards. Other seats appear round the board with their card counts, points, spare pieces, road length and Knights. The room rolls the dice, shuffles the deck, and draws stolen cards.

Every decision runs on a clock that every seat can see. When a clock runs out, the room makes that decision for the seat. If your turn runs out of time, it ends and you keep your cards. If you do nothing at all for two of your turns in a row, or for a whole turn of the initial placement, the room disconnects you for inactivity and a bot plays your seat from then on; every seat sees that you are away. Choose **Join again**, or open the invite link, to take your seat back where the bot left off. The page never reconnects on its own after an inactivity disconnect, and a page that lost its network while you were away does not take your seat back when the network returns: it shows the disconnect and waits for **Join again**.

The game goes on without you only while another player is connected. When the last player leaves, alone with bots or not, the game pauses: no clock runs and no bot moves. The room stays open for one hour. Open the invite link within it and the game continues where it stopped, with the time each clock had left. After an hour with nobody connected the room is deleted, whether it is a lobby, a running game, or a finished one.

## Accounts

Nobody needs an account. A player can sign in with Discord from the front page or from an invite, before they take a seat. The table then shows their Discord name and picture, as they were when they sat down, and a guest gets a random name with a number, such as `Bob#1234`, each time they take a seat. In the lobby a guest can change their name, but not the number, by pressing it on their own chair. Once the game starts it stays. Bots go by their color. The server passes the pictures on, so other players never contact Discord or see a Discord ID.

The server keeps accounts with [Better Auth](https://better-auth.com) over a [Turso](https://turso.tech) database. A seat remembers the account that took it, but the browser holds the key to it, so the game goes on if the accounts database is down.

## Initial placement

On your turn the board marks every place you may build. Click or tap one to place your settlement, then one beside it for its road. The line above your hand always says what to do next.

For keyboard play, focus moves to the board's places when it is your turn. Press Tab to go through them, and Enter or Space to choose one. A screen reader hears each place by the terrain around it, such as `Settlement: forest 8, hills 5`.

The loudspeaker in the corner opens the volume of the sound effects and a mute. ArrowUp and ArrowDown change the volume from anywhere in a room.

On a large window the whole interface is drawn larger, and on a small laptop a little smaller. The tile with two arrows in the corner sets how much: **Auto**, which suits the window and never makes the board smaller, or a fixed size from 0.9× to 2.5×. It lists only the sizes at which nothing on the table touches, and a window with one such size has no tile. The browser remembers the choice.

Seats place in forward order, then reverse order. Each seat places two settlements and two roads. The second settlement grants resources from adjacent productive hexes immediately.

## Turns

After the final road, the player who placed first rolls: press the dice. They lie beside the player whose turn it is. Non-seven rolls produce resources from matching hexes. Your spare pieces lie beside your hand, each with how many are left and what it costs. Press **Road**, **Settlement** or **City** to mark its legal places on the board, then click one. Press the piece again, or Escape, to put it back. A piece you can afford but cannot use says why. **End turn** passes play to the next seat.

A seven grants no resources. Each seat holding more cards than the card limit, usually seven, discards half, rounded down, in its own browser, all at the same time. Press the cards to put back, then **Discard**. The roller then clicks a different hex for the robber, though not one where only they have built. Under the friendly robber, the hexes of players who show fewer than 3 points are closed to it, and if every other hex is closed it stays where it is. It steals one random card from an opponent there who holds any. With two or more to rob, the roller chooses who. Only the thief and the victim can read in their logs which card it was. Play returns to building and ending the turn without another roll.

Around the board you always see the bank's piles, which get thinner as they empty, with their counts unless the host hid them, how many roads, settlements and cities each player can still build, and who holds Longest Road and Largest Army. **Game Log** shows what everyone did, newest first, with the pieces and cards it was done with, and what each roll paid to whom. It never names a place on the board.

## Trades

After you roll, choose **Trade**, or press a card in your hand. Press the resources you give and the ones you want, one press for each card; the minus below a resource takes one back. Then send the same trade where you like:

- **Trade with the bank** takes one card for four equal ones, three with an owned generic port, or two of the resource of an owned matching port. The mat shows your rate under each resource. Trades stack: at three for one, three brick and three ore buy two lumber at once. A settlement or city at either end of the port gives you its rate; roads do not.
- **Offer to everyone** asks every other player at once. Each answers from their side of the table, and you choose whom to trade with.

The others can accept, decline, or counter. **Counter** opens the same mat filled in with the offer. **Take it back** closes your own offer. Cards move only when you confirm a trade with one player, and an offer that asks for cards you do not hold can still be countered or declined. Ordinary actions resume after acceptance or close. When any seat acts, a trade that you are still putting together is cleared.

## Development cards

Buy a development card during actions for one wool, grain, and ore. Your log names the card; the others only read that you bought one. Your hand always lists your cards, and marks those that wait for your next turn. Other players see only how many you hold. New action cards wait until your next turn; victory points count immediately and cannot be played.

Play one ready action card before or after rolling, by pressing it in your hand. Knight moves the robber and steals. Road Building marks the places for two free roads. Year of Plenty and Monopoly ask for resources, and the last one you press plays the card; **Keep the card** or Escape spends nothing. When someone wins, the final score lists every player and says how many of the winner's points were hidden. **See the board** puts it aside.

## Project status and contributing

The [roadmap](docs/roadmap.md) tracks the project's milestones and current progress, and [Bots](docs/bots.md) describes how bot opponents play.

Want to contribute or work on the codebase? See [CONTRIBUTING.md](CONTRIBUTING.md).
