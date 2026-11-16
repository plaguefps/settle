# Settle verification map

Start with the parent skill's launch and doctor in a private tab and server. Hot-seat journeys use `/` and go away in the next PR (M7-2). Every rule map below has an `Online` section for the same journey in a room on its own stack, with one tab and one cookie jar per seat. The fresh baseline is seed 2025, three seats, empty ownership and resource hands, and supplies of 5 settlements, 15 roads and 4 cities per seat.

- [Full-game acceptance](full-game.md) guides uninterrupted native public play from setup to ten, with strategic production, legal trades, cards, score accounting, and terminal evidence.
- [Initial placement](initial-placement.md) covers native markers, keyboard selection, confirmation, snake order, immediate resources, ownership, and completion for three and four seats.
- [Development cards](development.md) covers private hand reveal, purchases, all card controls, free-road input, awards and exact terminal totals.
- [Normal turns](normal-turns.md) covers real dice, production, purchases, city upgrades, end turn, and complete seven resolution.
- [Bank and port exchanges](maritime.md) covers captured single-card exchanges and owned-port rates.
- [Player negotiation](negotiation.md) covers proposal, counter, acceptance, decline, cancellation, and captured drafts.
- [Board and reset controls](board-controls.md) covers seat count, restart, new board, and reload. It is hot-seat only and has no online equivalent.
- [Topology and gallery](topology-gallery.md) covers the public overlay and artwork inspection.
- [Online room](online-room.md) covers creating a room, joining by invite link with one cookie jar per seat, starting, per-seat privacy, reconnect, and reload against `vpr dev:online`.

Read the matching map before acting. Record every entry point as passed, failed, or skipped. A single full setup proves only the count and input paths it used. Full placement coverage requires both counts, keyboard, mouse, and touch. `apps/web/test/verify-online.mjs` covers them through rooms. Capture status and resource observations after every piece. Do not infer a touch pass from a mouse click.
