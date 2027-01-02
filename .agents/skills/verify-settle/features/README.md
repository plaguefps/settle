# Settle verification map

Start with the parent skill's launch and doctor in private tabs and a stack of your own. Every journey runs in a room, with one tab and one cookie jar per seat; see [the room map](room.md). A room's board is random. A fresh room has an empty board and empty hands.

- [Full-game acceptance](full-game.md) guides uninterrupted native play from setup to ten, with production, legal trades, cards, score accounting, and terminal evidence.
- [Initial placement](initial-placement.md) covers placing on the board by mouse, touch and keyboard, snake order, immediate resources, ownership, and completion for three and four seats.
- [Development cards](development.md) covers the always-listed own hand, purchases, all card controls, free-road input, awards and exact terminal totals.
- [Normal turns](normal-turns.md) covers real dice, production, purchases, city upgrades, end turn, and complete seven resolution.
- [Trades](trading.md) covers the one trade builder: bank and port exchanges, proposals, counters, acceptance, decline, and cancellation.
- [Room](room.md) covers creating a room, joining by invite link with one cookie jar per seat, adding bots, starting, per-seat privacy, reconnect, reload, and what happens when nobody is connected, against `vpr dev`.

Read the matching map before acting. Record every entry point as passed, failed, or skipped. A single full setup proves only the count and input paths it used. Full placement coverage requires both counts, keyboard, mouse, and touch. `apps/web/test/verify-rooms.mjs` covers them through rooms. Capture status and resource observations after every piece. Do not infer a touch pass from a mouse click.
