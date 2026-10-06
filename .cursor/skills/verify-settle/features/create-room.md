# Create a room

Create room lets a guest open a private lobby from the public rooms page. The room URL carries the id, and the lobby heading reads Get ready to play.

## Sub-features

- `create-guest` enables `Create Room` after the guest identity resolves.
- `create-navigate` opens `/room/` plus that room's id.
- `create-lobby` shows the heading Get ready to play to the host.

## How to get to it (user POV)

- Open `/`.
- Choose the `Create Room` button under the public rooms list.

## Driving it with control-ui

Preconditions:

- Settle is healthy at `http://localhost:3000`.
- The button named `Create Room` is enabled.

- **Open the lobby.** Go to `BASE_URL`. Run `page.goto(BASE_URL)` and `page.getByRole("button", { name: "Create Room" })`. The button is visible. The heading reads `Find a game`.
- **Create the room.** Choose `Create Room`. Run `page.getByRole("button", { name: "Create Room" }).click()`. The URL path matches `/room/` plus an id. `isRoomPath` accepts that pathname.
- **Land in the lobby.** Read the room heading. Run `page.getByRole("heading", { name: "Get ready to play" })`. The heading is visible.
- **Scripted path.** The helper creates this room and continues through one setup settlement. Run `BASE_URL=http://localhost:3000 SHOT=/tmp/settle-verify/setup-settlement.png bun run drive:room`. A line starts with `drive-settle ok` and the png exists at `SHOT`.

## Gotchas

- `Create Room` stays disabled until the guest identity resolves. A click before that does nothing.
- The button shows a spinner while the room is being created. Wait for the `/room/` path.
- Creating a room does not start the match. The heading Get ready to play is the lobby, not the board.
