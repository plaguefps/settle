# Setup turn

Setup turn lets the host add a CPU, ready up, start the match, and place the first settlement. The log then gains a line that says built a Settlement.

## Sub-features

- `setup-cpu` seats a CPU opponent from the host lobby.
- `setup-ready` marks the human ready.
- `setup-start` begins the match once two seats exist and every human is ready.
- `setup-settlement` places one settlement on a highlighted vertex.

## How to get to it (user POV)

- Create a room, as in [Create a room](./create-room.md).
- Choose `Add CPU opponent`.
- Choose `Ready up`.
- Choose `Start Game`.
- When the settlement piece button is enabled, click a highlighted vertex.

## Driving it with control-ui

Preconditions:

- A guest room is open and the heading `Get ready to play` is visible.
- This browser context is the host.
- `Create Room` was enabled before the room existed.

- **Add a CPU.** Choose `Add CPU opponent`. Run `page.getByRole("button", { name: "Add CPU opponent" }).click()`. A seat shows the text `CPU`.
- **Ready.** Choose `Ready up`. Run `page.getByRole("button", { name: "Ready up" }).click()`. The same button then reads `Ready ✓`.
- **Start.** Choose `Start Game`. Run `page.getByRole("button", { name: "Start Game" }).click()`. The control waits until the button is enabled.
- **Wait for the human settlement.** The CPU may act first. The dock shows a settlement piece button whose text is `5`. Wait until that button is enabled. The road piece button, text `15`, stays disabled until the settlement exists.
- **Place the settlement.** Look for a button whose name matches `settlement` or `vertex`. Run `page.getByRole("button", { name: /settlement|vertex/i })`. If one exists, click it. If none exists, screenshot the page, then click the highlighted vertex on the `div.cursor-grab` canvas. The log gains another `built a Settlement` line, and the road piece button becomes enabled.
- **Scripted path.** The helper performs this whole sequence. Run `BASE_URL=http://localhost:3000 SHOT=/tmp/settle-verify/setup-settlement.png bun run drive:room`. A line starts with `drive-settle ok` and `SHOT` shows the board after the settlement.

## Gotchas

- `Start Game` stays disabled with one human and no CPU. The room remains in the lobby.
- Vertices have no accessible name. The settlement and road piece buttons show stock counts, not the words Build Settlement or Build Road. Click the canvas only after a fresh screenshot shows the highlighted vertex.
- A click that misses the vertex leaves the settlement piece button enabled and does not add a log line.
- Proof is a new `built a Settlement` log line. A screenshot of the board alone is not.
- Do not place the road in this recipe unless the feature under test asks for it. This recipe stops after one settlement.
