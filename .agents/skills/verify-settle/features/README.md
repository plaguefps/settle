# Settle verification map

Start with the parent skill's launch and doctor in private tabs and a stack of your own. Every journey runs in a room, with one tab and one cookie jar per seat; see [the online room map](online-room.md). A room's board is random. A fresh room has empty ownership and resource hands, and supplies of 5 settlements, 15 roads and 4 cities per seat.

- [Full-game acceptance](full-game.md) guides uninterrupted native play from setup to ten, with production, legal trades, cards, score accounting, and terminal evidence.
- [Initial placement](initial-placement.md) covers native markers, keyboard selection, confirmation, snake order, immediate resources, ownership, and completion for three and four seats.
- [Development cards](development.md) covers private hand reveal, purchases, all card controls, free-road input, awards and exact terminal totals.
- [Normal turns](normal-turns.md) covers real dice, production, purchases, city upgrades, end turn, and complete seven resolution.
- [Bank and port exchanges](maritime.md) covers captured single-card exchanges and owned-port rates.
- [Player negotiation](negotiation.md) covers proposal, counter, acceptance, decline, cancellation, and drafts that survive or close when another seat acts.
- [Topology](topology.md) covers the board's shared-vertex and shared-edge overlay.
- [Online room](online-room.md) covers creating a room, joining by invite link with one cookie jar per seat, starting, per-seat privacy, reconnect, and reload against `vpr dev:online`.

Read the matching map before acting. Record every entry point as passed, failed, or skipped. A single full setup proves only the count and input paths it used. Full placement coverage requires both counts, keyboard, mouse, and touch. `apps/web/test/verify-online.mjs` covers them through rooms. Capture status and resource observations after every piece. Do not infer a touch pass from a mouse click.
