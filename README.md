# Settle

Settle is a browser-based adaptation of base Catan for three or four players. Friends play a complete game in a private room, each from their own browser, from initial placement through own-turn victory. Bots can fill empty seats, so one person can also play alone. The room runs on a local worker. It is not deployed yet.

## Run locally

Use Node.js 26 or another version supported by `engines.node` in [package.json](package.json), the Vite+ `vp` CLI, and `sqld`, the local database server that comes with the [Turso CLI](https://docs.turso.tech/cli/installation). You need no Turso account.

```sh
vp install --frozen-lockfile
vpr dev
```

Open the `url` it prints, [localhost:5199](http://localhost:5199) unless that port is taken. `vpr dev` starts the web site, the room worker and a local accounts database together. The database is a SQLite file under `.alchemy/accounts`; delete that directory while the stack is stopped to start over. `vpr dev:web` starts the site alone, which cannot create a room.

## Rooms and seats

Choose **Create a room**. You become Red, the host, and the address becomes the invite link `/r/<code>`. Share it. Each player who opens the link and joins takes the next open seat. Players are named by the color they play: Red, Blue, Orange and White, in seat order. Before the game starts, the host can choose **Seat a bot** to give the next empty chair to a bot, and can remove a player or a bot. Start once the first three chairs or all four are taken. After that nobody can join, and no player or bot can be removed. To play alone, add two or three bots. Bots play the whole game, answer your trade offers and make their own; [Bots](docs/bots.md) says how they play.

A seat belongs to the browser that joined. Reloading or reconnecting returns to the same seat. To play several seats on one machine, open each in a separate browser profile, or use the hosts `b.localhost`, `c.localhost`, and `d.localhost` on the same port.

Each browser shows only its own resources and development cards. Other seats appear round the board with their card counts, points, spare pieces, road length and Knights. The room rolls the dice, shuffles the deck, and draws stolen cards.

Every decision runs on a clock that every seat can see. When a clock runs out, the room makes that decision for the seat. If your turn runs out of time, it ends and you keep your cards. If you do nothing at all for two of your turns in a row, or for a whole turn of the initial placement, the room disconnects you for inactivity and a bot plays your seat from then on; every seat sees that you are away. Choose **Join again**, or open the invite link, to take your seat back where the bot left off. The page never reconnects on its own after an inactivity disconnect, and a page that lost its network while you were away does not take your seat back when the network returns: it shows the disconnect and waits for **Join again**.

The game goes on without you only while another player is connected. When the last player leaves, alone with bots or not, the game pauses: no clock runs and no bot moves. The room stays open for one hour. Open the invite link within it and the game continues where it stopped, with the time each clock had left. After an hour with nobody connected the room is deleted, whether it is a lobby, a running game, or a finished one.

## Accounts

Nobody needs an account. The server can keep them, with [Better Auth](https://better-auth.com) over a [Turso](https://turso.tech) database, but there is no way to sign in yet. A seat belongs to the browser that joined, signed in or not, and the game goes on if the accounts database is down.

The tables are defined with [Drizzle](https://orm.drizzle.team), and each start or deploy applies the migrations in `apps/server/migrations`. Better Auth's own tables are generated. After changing its options, plugins or version, run these in `apps/server` and commit the result:

```sh
vpr schema:auth
vpr schema:migration
```

## Initial placement

On your turn the board marks every place you may build. Click or tap one to place your settlement, then one beside it for its road. The line above your hand always says what to do next.

For keyboard play, focus moves to the board's places when it is your turn. Press Tab to go through them, and Enter or Space to choose one. A screen reader hears each place by the terrain around it, such as `Settlement: forest 8, hills 5`.

Seats place in forward order, then reverse order. Each seat places two settlements and two roads. The second settlement grants resources from adjacent productive hexes immediately.

## Turns

After the final road, Red rolls: press the dice. They lie beside the player whose turn it is. Non-seven rolls produce resources from matching hexes. Your spare pieces lie beside your hand, each with how many are left and what it costs. Press **Road**, **Settlement** or **City** to mark its legal places on the board, then click one. Press the piece again, or Escape, to put it back. A piece you can afford but cannot use says why. **End turn** passes play to the next seat.

A seven grants no resources. Each seat holding more than seven cards discards half, rounded down, in its own browser, all at the same time. Press the cards to put back, then **Discard**. The roller then clicks a different hex for the robber, though not one where only they have built. It steals one random card from an opponent there who holds any. With two or more to rob, the roller chooses who. Only the thief and the victim can read in their logs which card it was. Play returns to building and ending the turn without another roll.

Around the board you always see what the bank holds, the development cards left to buy, how many roads, settlements and cities each player can still build, and who holds Longest Road and Largest Army. **History** lists what everyone did, newest first. It never names a place on the board.

## Trades

After you roll, choose **Trade**, or press a card in your hand. Press the resources you give and the ones you want, one press for each card; the minus below a resource takes one back. Then send the same trade where you like:

- **Trade with the bank** takes one card for four equal ones, three with an owned generic port, or two of the resource of an owned matching port. The mat shows your rate under each resource. Trades stack: at three for one, three brick and three ore buy two lumber at once. A settlement or city at either end of the port gives you its rate; roads do not.
- **Offer to everyone** asks every other player at once. Each answers from their side of the table, and you choose whom to trade with.

The others can accept, decline, or counter. **Counter** opens the same mat filled in with the offer. **Take it back** closes your own offer. Cards move only when you confirm a trade with one player, and an offer that asks for cards you do not hold can still be countered or declined. Ordinary actions resume after acceptance or close. When any seat acts, a trade that you are still putting together is cleared.

## Development cards

Buy a development card during actions for one ore, wool, and grain. Your log names the card; the others only read that you bought one. Your hand always lists your cards, and marks those that wait for your next turn. Other players see only how many you hold. New action cards wait until your next turn; victory points count immediately and cannot be played.

Play one ready action card before or after rolling, by pressing it in your hand. Knight moves the robber and steals. Road Building marks the places for two free roads. Year of Plenty and Monopoly ask for resources, and the last one you press plays the card; **Keep the card** or Escape spends nothing. When someone wins, the final score lists every player and says how many of the winner's points were hidden. **See the board** puts it aside.

## Preview a production build

```sh
vpr build
vp -C apps/web preview
```

Open the local URL printed by the preview command. The preview serves the site alone, without the room worker.

## Project status

The [roadmap](docs/roadmap.md) lists the ten milestones, their finish lines, and current progress. [Bots](docs/bots.md) describes what a bot does when it stands in for an absent player. [AGENTS.md](AGENTS.md) contains package responsibilities, architecture, and development checks.
