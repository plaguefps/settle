# Initial placement

Seats place two settlements and two touching roads each. The second settlement grants resources immediately, then setup hands off to normal turns.

## Sub-features

- `placement-input` places on the board by mouse, touch and keyboard.
- `placement-order` alternates settlement and road in seat order from the seat the room drew to go first: A B C C B A or A B C D D C B A when that is A, B C A A C B when it is B of three.
- `placement-accounting` observes the pieces, first-round zero hands and exact immediate second-round grants.
- `placement-complete` preserves the final board, leaves no place marked, and offers the seat that placed first a roll.

## How to get to it (user POV)

- Start a room per [the room map](room.md) with three or four joined seats. The host's `Start game with N players` sets the count.
- In the placing seat's tab, click a marked place for the settlement, then one beside it for the road. By touch, the first tap shows the piece over the place (`#build-here`), and a second tap on either builds.
- By keyboard, focus is on the places (`#board-targets`) when they appear. Press Tab to reach one, then Enter or Space.

## Driving it with `preview_*`

Preconditions:

- One preview tab and one cookie jar per seat. Start recording. Read `#turn-status`, the hand and the `aria-label` of each `#board-targets button` before input.

- Only the placing seat's tab marks places; its status reads `Place a settlement` or `Place a road next to it`, and every other tab reads `Blue is placing a ...`. A place is named by its terrain, such as `Settlement: forest 8, hills 5`, and its element id is `target-<engine id>`.
- Run a complete three-seat setup and a complete four-seat setup. Use Tab with alternating Enter and Space for one complete run. For another, click the board and include a real touch tap if the available browser driver supports touch. Record unavailable touch as skipped, or use `verify-rooms.mjs`'s real touch path as separately recorded supplemental proof.
- Before each placement record the place's full name and the status. A settlement label lists adjacent terrain and numbers. On first settlement expect no resources. On second settlement add one lumber per forest, wool per pasture, grain per fields, brick per hills, ore per mountains, and zero per desert. Each tab shows resources only for its own seat: check each seat's grant in its own tab after the settlement, before its road, and its card count in every other tab. Roads grant nothing. Compare all hands after every piece.
- To click the board itself instead of an element, take the button's bounding rectangle from a read-only evaluation and click its middle through `preview_act({action:"click",x,y,tabId})`. Re-read it after scrolling or resizing.
- After each input require the status to advance once in every tab, the piece to stand where you clicked, and every log to read `You placed a Settlement` or `Blue placed a Settlement`, with no place named. Check the next status against the snake order, not merely that its text changed. The same last seat places twice at the round boundary.
- Capture the first second-settlement grant before placing its road; every log adds a line such as `Blue got 1 lumber, 1 brick`. At completion every seat must have exactly two settlements and two roads on the board. Check rendered piece colors against the color beside each player's name.
- Require `Your turn: roll the dice`, no marked place, and focus on the dice (`#roll`) in the tab of the seat that placed first. That seat's resource counts in its own tab, every other seat's card count, and all pieces must match the completed setup exactly. Save final snapshot, screenshot, transcript and recording.
- For public negative input, click an unmarked board location and require unchanged status, pieces and hands. Do not inject invalid attempts to claim a normal user rejection path.

## Gotchas

- The legal places change after every piece. Re-read them before each action.
- All resource counts start at zero. Compare per-resource counts, not only totals. The first road of round two comes after the immediate grant.
- A screenshot alone does not prove snake order or immediate resources. Preserve the intermediate transcript.
- `apps/web/test/verify-rooms.mjs` (default journey `setup`) runs this through rooms on `vpr dev`: four seats by keyboard with alternating Enter and Space, three seats by mouse on the board with one touch tap, exact own-tab grants and cross-tab counts at every piece, and the first seat's focused Roll. Two checks are synthetic: a double DOM click on a place sends one placement, and an outgoing message changed to name a taken place comes back as `That place is already taken.` Do not use those injections in this acceptance journey.
