# Initial placement

> Hot-seat at `/` goes away in the next PR (M7-2). Use the online section below for new runs.

Fixed seats place two settlements and two touching roads each. The second settlement grants resources immediately, then setup hands off to normal turns.

## Sub-features

- `placement-input` uses native legal V/E markers by mouse and touch, or the labeled selector and Place button by pointer and keyboard.
- `placement-order` alternates settlement and road in seat order A B C C B A or A B C D D C B A.
- `placement-accounting` observes ownership, supplies, first-round zero hands and exact immediate second-round grants.
- `placement-complete` preserves the final board and removes placement controls and offers A a roll.

## How to get to it (user POV)

- Open `/` and click or tap a legal V marker, then a touching E marker.
- Choose a target from `Settlement target for seat A` or the current seat/kind label, then click `Place settlement` or `Place road`.
- Tab to the target selector, use arrows, Tab to Place, and press Enter or Space.
- Use `Seats (changing restarts setup)` to select either three or four seats.

## Driving it with `preview_*`

Preconditions:

- Doctor passed. Start recording. Read `#setup-status`, `.seat-summary` and current `#placement-target option` labels before input.

- Run a complete three-seat setup and a complete four-seat setup. Use arrows and Tab with alternating Enter/Space for one complete run. For another, use mouse markers and include a real touch tap if the available browser driver supports touch. Also exercise selector plus pointer confirmation. Record unavailable touch as skipped, or use the existing Playwright verifier's real touch path as separately recorded supplemental proof.
- Keyboard entry uses `preview_act` press actions. Tab until read-only `document.activeElement.id` is `placement-target`. Press ArrowDown to choose the first legal option. Wait until `.placement-controls button` is enabled before Tab and Enter or Space. After confirmation, wait for the expected new status and focus before the next key. Tool completion alone does not mean the Foldkit update rendered. Use `preview_wait_for` for the expected status text, or a bounded read-only `preview_evaluate` wait on DOM state. After each nonterminal placement expect focus back on `placement-target`; after completion expect `roll`. A select action is useful for pointer selection, but does not prove arrows work.
- Before each placement record the full target label and status. A settlement label lists adjacent terrain and numbers. On first settlement expect no resources. On second settlement add one lumber per forest, wool per pasture, grain per fields, brick per hills, ore per mountains, and zero per desert. Compare every seat's `dt`/`dd` hand after the settlement, before its road. Roads grant nothing. Compare all hands after every piece.
- For canvas input, scroll to the board and take a screenshot. Read only the chosen public option's value and `settle-board canvas` bounding rectangle. Parse each `v:x:y` in that value. For each vertex compute local X as `x * sqrt(3) / 2 * 58` and Y as `y * 29`. An edge target is the mean of its two vertices. With `s=min(rect.width/720,rect.height/660)`, click at `rect.x+rect.width/2+X*s`, `rect.y+rect.height/2+Y*s` through `preview_act({action:"click",x,y,tabId})`. Re-read geometry after scrolling/resizing. This targets rendered markers using public labels without reading or modifying the engine.
- After each input require the status to advance once, the selected target to appear in the current seat's `.owned-pieces`, and supplies to decrease by one of the placed kind only. Check the next status against the snake order, not merely that its text changed. The same last seat places twice at the round boundary.
- Capture the first second-settlement grant before placing its road. At completion every seat must own exactly two distinct settlement IDs and two road IDs. Check each road was a legal touching choice after that seat's settlement. Every supply reads `Supply remaining: 3 settlements, 13 roads, 4 cities.` Check rendered piece colors against the red/blue/orange/white seat labels.
- Require `Seat A. Roll the dice.`, no `#placement-target`, and a focused **Roll dice** button. Seat A's five resource counts, every other seat's card count, and all pieces must match the completed setup exactly. Save final snapshot, screenshot, transcript and recording.
- For public negative input, click an unmarked board location and require unchanged status, ownership, supplies, and hands. Do not inject invalid attempts to claim a normal user rejection path.

## Gotchas

- Legal target labels change after every piece. Re-read them and canvas bounds before each action.
- All resource counts start at zero. Compare per-resource counts, not only totals. The first road of round two comes after the immediate grant.
- A screenshot alone does not prove snake order or immediate resources. Preserve the intermediate transcript.
- `verify-setup.mjs` supplements this journey with touch and exact resource assertions. Its synthetic stale-event, DOM replay, and render-failure portions are boundary injection, not user paths. Do not use those injections in this acceptance journey.

## Online

Start a room per [the online room map](online-room.md), one preview tab and one cookie jar per seat. Only the placing seat's tab offers `#placement-target` options; every other tab reads `Waiting for seat X` and the status `Seat X (color), round N of 2, is placing a ...`. Online target labels read `V1 (v:-5:-1) · fields 5`. Drive keyboard, mouse markers, and touch in the placing seat's tab exactly as above. After an accepted placement the acting tab focuses `#placement-target` when the same seat places next, `#setup-status` when another seat does, and `#roll` after the last road.

Each tab shows resources only for its own seat. Check each seat's immediate grant in that seat's tab, and its card count in every other tab. Supplies and owned pieces are public in every tab.

`apps/web/test/verify-online.mjs` (default journey `setup`) runs this through rooms on `vpr dev:online`: four seats by keyboard with alternating Enter and Space, three seats by mouse with one touch tap, exact own-tab grants and cross-tab counts at every piece, final supplies, and A's focused Roll. Its synthetic checks are labeled: a double DOM click on Place sends one placement, and a dispatched stale `placement-attempted` event comes back as `The room rejected that placement`.
