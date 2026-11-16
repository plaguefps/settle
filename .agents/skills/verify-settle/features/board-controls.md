# Board and reset controls

> Hot-seat only. Restart, the seat-count selector, and New board go away with hot-seat in the next PR (M7-2). A room has no reset; the host picks three or four seats by who joins before Start, and each room gets a new random board. Reload in a room is covered by [the online room map](online-room.md).

Users can restart placement, change the fixed seat count, or generate the next board.

## Sub-features

- `reset-restart` clears setup on the same seed and seat count.
- `reset-count` resets setup on the same board with three or four fixed seats.
- `reset-board` increments seed and resets setup while retaining seat count.
- `reset-reload` opens a fresh default session without persistence.

## How to get to it (user POV)

- Choose `Restart setup` in Setup controls.
- Change `Seats (changing restarts setup)` by native dropdown or keyboard arrows.
- Choose `New board` above the board.
- Reload `/` through browser navigation.

## Driving it with `preview_*`

Preconditions:

- Doctor passed. Make at least one placement through the placement map before each reset. Record seed, count, hands, ownership, and board screenshot.

- Click the current snapshot's `Restart setup` button with `preview_act`. Require unchanged seed/count and terrain layout, empty ownership and zero hands for every seat, supplies 5/15/4, Seat A round 1 settlement, and no selected target.
- Change `#seat-count` using `preview_act` select values `['4']` and later `['3']`. Also exercise native arrows while focused. Require exactly A red/B blue/C orange/D white or A red/B blue/C orange panels, same seed/terrain, and the same cleared baseline. Check no D pieces remain after dropping to three.
- Click `New board`. Require seed increases from 2025 to 2026, retained count, reset baseline and a rendered new layout. Repeat once to distinguish a functioning increment from a fixed replacement. Capture before/after screenshots.
- Reload your own tab with the discovered `preview_navigate` schema to your recorded port and `/`. Require seed 2025, three seats, and cleared baseline. Record that this app has no persistence.
- Exercise reset buttons through keyboard Tab and Enter/Space as well as click. Save actions and outcomes for each entry point.

## Gotchas

- Restart and count changes deliberately preserve the board. New board deliberately preserves the count.
- Refs expire on navigation and snapshots. Take a new snapshot after reload.
- Synthetic stale-input checks in the existing verifier do not prove a user can submit stale input.

Restart is available during every turn phase, including seven and pending dice. New board immediately disables inputs and empties targets while keeping the displayed board. Repeated requests advance the latest requested seed. Late results cannot overwrite newer play. Renderer failure alerts persist across all reset controls.

Maritime exchange selection also clears on restart, seat-count change, and New board. No exchange can submit while board generation is pending. Renderer errors persist.
