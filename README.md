# Settle

Settle is a browser-based adaptation of base Catan for three or four players. It supports complete local games from initial placement through own-turn victory, including development cards, both awards, and public and hidden scoring. Online play and persistence are not implemented. Reloading starts fresh.

## Run locally

Use Node.js 26 or another version supported by `engines.node` in [package.json](package.json), and the Vite+ `vp` CLI.

```sh
vp install --frozen-lockfile
vpr dev
```

Open [localhost:5173](http://localhost:5173).

## Initial placement

Choose three or four seats. Click or tap a marked vertex to place a settlement, then a marked edge to place its touching road. Alternatively, choose a target from the labeled selector and confirm with **Place settlement** or **Place road**.

For keyboard play, Tab to the target selector, use arrows to choose a target, then Tab to the Place button. Press Enter or Space to confirm. Focus returns to the selector after each piece.

Seats place in forward order, then reverse order. Each seat places two settlements and two roads. The second settlement grants resources from adjacent productive hexes immediately. Seat panels show resources, remaining pieces, and owned locations.

After the final road, seat A can **Roll dice**. Non-seven rolls produce resources from matching hexes. Choose **Build piece** to show legal road, settlement, or city targets. Select a target and confirm, or click its board marker. Costs, bank, hands, and remaining pieces update after each purchase. **End turn** passes play to the next seat.

A seven grants no resources. Seats holding more than seven cards discard half, rounded down, in seat order. Enter all five resource counts and confirm **Discard cards**. The roller then selects a different **Robber hex target** or clicks an H marker. Choose an adjacent opponent explicitly, including an empty hand. A nonempty hand yields one random card. **Retry resource draw** keeps the same victim after a failed draw. Play returns to building and ending the turn without another roll. Development cards, both awards, and immediate own-turn victory are implemented. Online rooms and persistence are not implemented. Reloading starts fresh.

## Bank and port exchanges

During actions, choose **Bank or owned-port exchange**, then **Exchange cards**. Each command receives one card. Payment is four cards, three with an owned generic port, or two for the outgoing resource with its matching port. A settlement or city at either actual port endpoint grants access. Roads and nearby buildings do not. The selector shows payment and unavailable reasons. Focus returns to the selector for another exchange. Seven must finish before trading resumes.

## Player trades

During actions, choose **Propose as seat A to seat B** or another labeled participant pair. One participant must be the active seat. Enter Give and Request counts, then **Send offer**. The recipient can accept, counter with new terms, or decline. The proposer can cancel. Counters reverse the roles and require explicit acceptance. Only acceptance moves cards; the bank stays unchanged. An unaffordable request can still be countered or closed. Ordinary actions resume after acceptance or close. All seats share this local screen; these labels are not authentication.

## Board controls

- **Restart setup** clears placements and resources while keeping the board and seat count.
- Changing the seat count restarts setup on the same board.
- **New board** generates the next seeded board and keeps the seat count. The initial seed is 2025.
- **Show topology** overlays the board's shared intersections and edges.

The gallery below the board shows terrain, buildings in four player colors, and the robber.

## Preview a production build

```sh
vpr build
vp -C apps/web preview
```

Open the local URL printed by the preview command.

## Project status

The [roadmap](docs/roadmap.md) lists the eight milestones, their finish lines, and current progress. [AGENTS.md](AGENTS.md) contains package responsibilities, architecture, and development checks.

### Development cards

Buy a development card during actions for one ore, wool, and grain. The purchase log conceals its kind. Select **Reveal seat A development hand** for the active seat to see ready and bought-this-turn cards. Accepted actions conceal the hand again. New action cards wait until your next turn; victory points count immediately and cannot be played.

Play one ready action card before or after rolling. Knight requires robber movement and victim choice. Road Building requires each projected free road through **Free road target** or a canvas marker. Year of Plenty and Monopoly open native resource selectors. **Cancel card choice** spends nothing. The terminal status reports exact total points and the hidden contribution. Shared-screen concealment is a local presentation choice.
