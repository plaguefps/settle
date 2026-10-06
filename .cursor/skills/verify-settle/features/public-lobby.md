# Public lobby

Public lobby lets the host list a room, and lets another player join it from the table on `/` without typing the code.

## Sub-features

- `public-toggle` checks `Public room` in the host lobby.
- `public-row` shows that room on the lobby table.
- `public-join` uses the row's `Join` control and lands on the same room id.

## How to get to it (user POV)

- Create a room as the host.
- Check `Public room` under Match controls.
- In a second browser context, open `/` and choose `Join` on that room's row.

## Driving it with control-ui

Preconditions:

- Settle is healthy at `http://localhost:3000` from the single dev server.
- The host context is on a room whose heading reads `Get ready to play`.
- The second context is a fresh guest on `/`, with `Create Room` enabled.

- **List the room.** On the host, check `Public room`. Run `page.getByRole("checkbox", { name: "Public room" }).click()`. The checkbox is checked.
- **Find the row.** In the second context, open `/` and read the table. The host's room appears as a row with a `Join` button. Run `page.getByRole("button", { name: "Join" })`.
- **Join from the table.** Choose that `Join` control. Run `page.getByRole("button", { name: "Join" }).click()`.
- **Land on the same id.** The second context path is `/room/` plus the host's room id. The heading `Get ready to play` is visible.
- **Proof.** Screenshot the host checkbox, the lobby table, and the joiner's room. The joiner's path matches the host's room id.

## Gotchas

- `Public room` is a checkbox, not a button. The accessible name comes from the label.
- A room stays off the table until the checkbox is checked. A private room is reached with `Join Room` and the code, which is a different feature.
- The row control is named `Join`. The dialog opener is named `Join Room`.
- A full room shows `Full` instead of `Join` and the control is disabled.
