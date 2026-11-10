# Initial placement engine

`createSetup({ board, seatCount, generation })` starts local base Catan setup for
three or four fixed seats. `attemptPlacement({ setup, attempt })` returns an
accepted setup or a rejection reason. `projectSetup(setup)` derives pieces,
legal targets, supplies, resource hands, and progress.

The accepted placement prefix is the only rule state beside the board, seat
count, and generation. Each settlement is followed by a road touching that
settlement. Seats follow the snake order. A second settlement grants its adjacent
productive resources immediately. Setup ends after two pairs per seat.

Capture an attempt's expected generation and step from the displayed progress.
Preserve that token until delivery. For a restart, create a setup with a strictly
larger generation. Generations must be nonnegative safe integers. At exhaustion,
do not reuse a generation within the same local model lifetime.

The `Setup` schema validates restored prefixes with the placement rules. It
assumes valid board geometry from `@settle/game-model`. The engine does not repair
arbitrary topology. Callers decode external input with Effect Schema before
calling the typed synchronous functions.

Browser integration, normal turns, networking, and persistence controls belong
to later work. Run `pnpm --filter @settle/game-engine test` for the headless tests.
