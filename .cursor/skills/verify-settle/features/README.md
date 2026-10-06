# Settle verification map

This directory is the maintained source for verifying the player-facing behavior of Settle. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch Settle with `bun run db:start`, then `bun run db:migrate`, then `bun run dev`.
- Ready means `http://localhost:3000` returns the lobby.
- One `bun run dev` serves every browser context. A second server needs its own worktree, its own `.dev.vars` port, and its own `.wrangler/state`.
- Run the Doctor steps in `../SKILL.md` and require `Create Room` to be enabled.
- Drive the page through control-ui. The scripted room path is `bun run drive:room`.

## Driving conventions

- Start every recipe from the lobby unless its preconditions say otherwise.
- Prefer ARIA roles and accessible names over CSS selectors or coordinates.
- Button names to prefer: `Create Room`, `Join Room`, `Add CPU opponent`, `Ready up`, `Start Game`, `Public room`, and `Roll dice`.
- Look for an accessible name on the board first. Click the canvas only after a fresh screenshot shows the highlighted vertex or edge.
- Do not call `applyAction`. Do not remove proof artifacts during cleanup.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes the heading or prompt named in the feature file and a screenshot.
- The scripted room path prints a line that starts with `drive-settle ok` and writes `SHOT`.
- Record the feature file used with every artifact.
- Report an unreachable path with the attempted control and the unmet precondition.

## Features

- [Create a room](./create-room.md) covers the guest `Create Room` button and the room lobby.
- [Setup turn](./setup-turn.md) covers adding a CPU, readying, starting, and placing one setup settlement.
- [Join a room](./join-room.md) covers `Join Room` with a room code from a second browser context.
- [Log in](./login.md) covers Discord, Google, and returning as a guest.
- [Public lobby](./public-lobby.md) covers the `Public room` checkbox and the lobby `Join` control.
