# Join a room

Join room lets a second player enter a lobby with the room id. Both contexts show Get ready to play for that same id.

## Sub-features

- `join-dialog` opens the room-code dialog from `Join Room`.
- `join-code` enters the id and lands on that room.
- `join-same-room` shows the same room id to the host and the joiner.

## How to get to it (user POV)

- Have a host already inside a room. Copy the id from the `/room/` path.
- In a second browser context on the same server, open `/`.
- Choose `Join Room`, enter the room code, and choose `Join`.

## Driving it with control-ui

Preconditions:

- Settle is healthy at `http://localhost:3000` from the single dev server.
- A host context is already on `/room/` plus an id, with the heading `Get ready to play` visible.
- The second context has an enabled `Create Room` button, which means its guest identity is ready.

- **Read the id.** From the host page, take the pathname. It matches `/room/` plus an id.
- **Open the dialog.** In the second context, go to `/` and choose `Join Room`. Run `page.getByRole("button", { name: "Join Room" }).click()`. The dialog heading reads `Join a room`.
- **Enter the code.** Fill `Room code` with the id and choose `Join`. Run `page.getByLabel("Room code").fill(roomId)` and `page.getByRole("button", { name: "Join" }).click()`.
- **Land in the same lobby.** The second context URL path is `/room/` plus that same id. Run `page.getByRole("heading", { name: "Get ready to play" })`. The heading is visible.
- **Proof.** Screenshot both contexts. Each path ends with the same room id and each page shows `Get ready to play`.

## Gotchas

- Use a second browser context, not a second dev server. Both contexts share the one `bun run dev`.
- `Join` in the dialog stays disabled until the room code is non-empty.
- The table control named `Join` is the public-lobby path. This recipe uses the dialog opened by `Join Room`.
- A wrong id does not show `Get ready to play` for the host's room. Compare the path, not only the heading.
