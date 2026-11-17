# Normal turns

> Hot-seat at `/` goes away in a later PR (M7-3). Use the online section below for new runs.

Enter through a completed three-seat or four-seat setup at `/`. Read `#turn-status`, the acting seat's five resource counts, every other seat's card count, supplies, and bank. Start a recording before input. Use only native controls and real random dice in public play.

1. Require seat A awaiting roll and focus on **Roll dice**. Click it once. Pending dice has no actionable roll, build, or end-turn control.
2. Read both dice and their total. On a non-seven, compare the acting seat's resources, every card count, and the bank with matching occupied hexes. Settlements claim one and cities two. Resource shortages follow the engine. Capture before and after counts.
3. Choose road, settlement, or city through **Build piece**. Costs come from BuildingCosts. Selector options and board markers represent the same engine attempts. Record an available target, confirm with keyboard or native marker, and compare payment, remaining supply, ownership, and building kind. City replaces its settlement at the same vertex and returns settlement supply.
4. During actions, exercise [bank and port exchanges](maritime.md) when cards permit. Click **End turn** and require the next seat's focused **Roll dice**. Observe a complete rotation when random play permits.
5. A seven grants no resources. Record roller, the acting seat's resources, every card count, and bank. If discards are required, check the separately announced actor. Its panel and discard editor show its own resources, and every other panel shows a count. Enter the exact required total across all five labeled resource fields and confirm **Discard cards**. Each outstanding seat acts once, in A/B/C/D order.
6. The roller chooses **Robber hex target** through `#placement-target`, confirms **Move robber to hex**, or clicks a native H marker. Use keyboard DOM and canvas across the three/four-seat journeys. All different hexes, including desert, are legal. Record the new live hex and unchanged generated board. Toggle topology and require the live position to persist.
7. Choose **Steal from seat X (N cards)** explicitly even for a sole or empty opponent. Empty hands finish without a draw. With no adjacent opponents movement finishes immediately. A nonempty victim produces a one-card transfer: the thief's and victim's card counts change by one, the log names no resource, and the bank is unchanged. Require original seven dice, build/end-turn controls, no reroll, and the next seat's Roll dice after End turn.
8. Try legal play long enough to accumulate more than seven cards. Record public discard, empty victim, production blocking, and naturally pending reset paths as observed or unobserved. Failure/retry and capacity exhaustion are deterministic fixtures, not public randomness proof. Restart must restore the initial desert. Never inject state, dice, or custom events into public acceptance.

Public purchases depend on random resources before seven. Report each road, settlement, city, and doubled-production path as observed or blocked. A seven pass does not pass an unobserved purchase.

Story and Scene tests resolve deterministic dice commands and use validated Game fixtures. Renderer fixtures at `/test/board.html` and `/test/pieces.html` prove adapter input, cities, and textures. These are labeled fixtures, separate from public play. Production has no forced-dice or model-mutation control.

## Construction victory

Read each seat's points, continuous road length, and Longest Road badge after construction. At five connected roads require the two-point award. Extend a challenger to tie and verify the incumbent retains it. A settlement can cut a road and change ownership. At ten points on the active seat's turn require the winner announcement, focus on `#turn-status`, no trade/build/turn controls, and no board targets. Inspect the final board, then restart. Off-turn ten points wait until turn entry.

`/test/victory.html` is a separately labeled validated terminal fixture for winner rendering, focus, empty controls, final-board inspection, and reset. It does not prove a natural game. Record the precise endpoint of public play separately.

## Online

In a room, only the tab whose seat must act has Roll, Build, End turn, the discard editor, the robber target, or victim buttons. The room rolls dice and draws stolen cards; no tab can force or retry them. Check production in each seat's own tab and the card counts in the others. The log names the roll (`Seat X rolled a + b = n.`), placements, discards and thefts as counts (`Seat X stole 1 card from seat Y.`), robber moves, and turn changes.

On a seven, each owing seat discards in its own tab in seat order, then the roller moves the robber (keyboard selector or canvas marker) and chooses a victim. A view the room pushes moves focus only when it hands that tab a decision it did not have: the next discarder's tab focuses `#discard-brick`, and after the last discard the roller's tab focuses `#placement-target`. A tab whose seat has nothing new keeps its focus. `verify-online.mjs` (journey `parity`) rolls, discards and moves the robber by keyboard and records each tab's `document.activeElement`. `verify-online.mjs` (journey `setup`) plays real rolls until a seven in both a four-seat room (keyboard robber) and a three-seat room (canvas robber), asserts that no card count changed on the seven, discards in each owing tab, and ends the turn. Construction victory is in [full-game acceptance](full-game.md#online).

Restart, the seat-count selector, and New board do not exist online. The room never stores a pending or failed draw, so dice and theft failure and retry have no online path; `apps/server` room-state tests pin that every draw resolves before a state is stored.
