# Settle

Settle is a browser-based adaptation of base Catan for three or four players. Friends play a complete game in a private room, each from their own browser, from initial placement through own-turn victory. Bots can fill empty seats, so one person can also play alone. The room runs on a local worker. It is not deployed yet.

## Run locally

Use Node.js 26 or another version supported by `engines.node` in [package.json](package.json), and the Vite+ `vp` CLI.

```sh
vp install --frozen-lockfile
vpr dev
```

Open the `url` it prints, [localhost:5199](http://localhost:5199) unless that port is taken. `vpr dev` starts the web site and the room worker together. `vpr dev:web` starts the site alone, which cannot create a room.

## Rooms and seats

Choose **Create a room**. You become seat A, the host, and the address becomes the invite link `/r/<code>`. Share it. Each player who opens the link and joins takes the next open seat. Before the game starts, the host can choose **Add a bot** to give the next open seat to a bot, and can remove a player or a bot. Start once seats A to C or A to D are taken. To play alone, add two or three bots. Bots answer your trade offers and make their own; [Bots](docs/bots.md) says how they play.

The invite link also works when every seat is taken and while the game runs: a friend who joins then takes over a bot's seat, with its cards and pieces. If the only bot is taking its turn, they join when it ends. The host can choose **Remove** on that friend's panel during the game, and the bot takes the seat back. Other players cannot be removed once the game has started.

A seat belongs to the browser that joined. Reloading or reconnecting returns to the same seat. To play several seats on one machine, open each in a separate browser profile, or use the hosts `b.localhost`, `c.localhost`, and `d.localhost` on the same port.

Each browser shows only its own resources and development cards. Other seats appear as card counts. The room rolls the dice, shuffles the deck, and draws stolen cards.

Every decision runs on a clock that every seat can see. When a clock runs out, the room makes that decision for the seat. If your placement or turn runs out of time, the room also disconnects you for inactivity and a bot plays your seat at once from then on; every seat sees that you are away. Choose **Join again**, or open the invite link, to take your seat back where the bot left off. The page never reconnects on its own after an inactivity disconnect, and a page that lost its network while you were away does not take your seat back when the network returns: it shows the disconnect and waits for **Join again**.

The game goes on without you only while another player is connected. When the last player leaves, alone with bots or not, the game pauses: no clock runs and no bot moves. The room stays open for one hour. Open the invite link within it and the game continues where it stopped, with the time each clock had left. After an hour with nobody connected the room is deleted, whether it is a lobby, a running game, or a finished one.

## Initial placement

On your turn, click or tap a marked vertex to place a settlement, then a marked edge to place its touching road. Alternatively, choose a target from the labeled selector and confirm with **Place settlement** or **Place road**.

For keyboard play, Tab to the target selector, use arrows to choose a target, then Tab to the Place button. Press Enter or Space to confirm. Focus returns to the selector after each piece.

Seats place in forward order, then reverse order. Each seat places two settlements and two roads. The second settlement grants resources from adjacent productive hexes immediately. Seat panels show remaining pieces and owned locations.

## Turns

After the final road, seat A can **Roll dice**. Non-seven rolls produce resources from matching hexes. Choose **Build piece** to show legal road, settlement, or city targets. Select a target and confirm, or click its board marker. Costs, bank, hands, and remaining pieces update after each purchase. **End turn** passes play to the next seat.

A seven grants no resources. Each seat holding more than seven cards discards half, rounded down, in seat order, from its own browser. Enter all five resource counts and confirm **Discard cards**. The roller then selects a different **Robber hex target** or clicks an H marker, and chooses an adjacent opponent explicitly, including one with an empty hand. A nonempty hand yields one random card. Play returns to building and ending the turn without another roll.

## Bank and port exchanges

During actions, choose **Bank or owned-port exchange**, then **Exchange cards**. Each command receives one card. Payment is four cards, three with an owned generic port, or two for the outgoing resource with its matching port. A settlement or city at either actual port endpoint grants access. Roads and nearby buildings do not. The selector shows payment and unavailable reasons. Focus returns to the selector for another exchange. Seven must finish before trading resumes.

## Player trades

After the active seat rolls and while no offer is open, the active seat can propose to any other seat, and every other seat can propose to the active seat. Enter Give and Request counts, then **Send offer**. The recipient can accept, counter with new terms, or decline. The proposer can cancel. Counters reverse the roles and require explicit acceptance. Only acceptance moves cards; the bank stays unchanged. An unaffordable request can still be countered or closed. Ordinary actions resume after acceptance or close.

The typed trade, discard, and card-choice fields are provisional. When any seat acts, the other browsers clear one that is still being filled in.

## Development cards

Buy a development card during actions for one ore, wool, and grain. The log never names the card. Your own browser always lists your ready and bought-this-turn cards. Other players see none of them. New action cards wait until your next turn; victory points count immediately and cannot be played.

Play one ready action card before or after rolling. Knight requires robber movement and victim choice. Road Building requires each projected free road through **Free road target** or a canvas marker. Year of Plenty and Monopoly open native resource selectors. **Cancel card choice** spends nothing. The terminal status reports exact total points and the hidden contribution.

## Board controls

**Show topology** overlays the board's shared intersections and edges. The room generates the board when it is created.

## Preview a production build

```sh
vpr build
vp -C apps/web preview
```

Open the local URL printed by the preview command. The preview serves the site alone, without the room worker.

## Project status

The [roadmap](docs/roadmap.md) lists the ten milestones, their finish lines, and current progress. [Bots](docs/bots.md) describes what a bot does when it stands in for an absent player. [AGENTS.md](AGENTS.md) contains package responsibilities, architecture, and development checks.
