# Normal turns

Enter through a completed three-seat or four-seat setup in a room. In each tab read `#turn-status`, that seat's own five resource counts, every other seat's card count, supplies, and bank. Start a recording before input. Use only native controls. The room rolls dice and draws stolen cards; no tab can force or retry them.

Only the tab whose seat must act has Roll, Build, End turn, the discard editor, the robber target, or victim buttons.

1. Require seat A awaiting roll and focus on **Roll dice** in A's tab. Click it once. While the roll awaits the room, Roll is disabled.
2. Read both dice and their total. On a non-seven, compare each seat's resources in its own tab, every card count, and the bank with matching occupied hexes. Settlements claim one and cities two. Resource shortages follow the engine. Capture before and after counts.
3. Choose road, settlement, or city through **Build piece**. Costs come from BuildingCosts. Selector options and board markers represent the same engine attempts. Record an available target, confirm with keyboard or native marker, and compare payment, remaining supply, ownership, and building kind. City replaces its settlement at the same vertex and returns settlement supply.
4. During actions, exercise [bank and port exchanges](maritime.md) when cards permit. Click **End turn** and require the next seat's tab to focus **Roll dice**. Observe a complete rotation when random play permits.
5. A seven grants no resources. Record roller, each seat's resources in its own tab, every card count, and bank. Each owing seat discards in its own tab in A/B/C/D order. Enter the exact required total across all five labeled resource fields and confirm **Discard cards**.
6. The roller chooses **Robber hex target** through `#placement-target`, confirms **Move robber to hex**, or clicks a native H marker. Use keyboard and canvas across the three- and four-seat journeys. All different hexes, including desert, are legal. Record the new live hex and unchanged generated board. Toggle topology and require the live position to persist.
7. Choose **Steal from seat X (N cards)** explicitly even for a sole or empty opponent. Empty hands finish without a draw. With no adjacent opponents movement finishes immediately. A nonempty victim produces a one-card transfer: the thief's and victim's card counts change by one, the log names no resource, and the bank is unchanged. Require the original seven dice, build and end-turn controls, no reroll, and the next seat's Roll dice after End turn.
8. Play long enough to accumulate more than seven cards. Record discard, empty victim, and production blocking paths as observed or unobserved. Never inject state, dice, or custom events into public acceptance.

A view the room pushes moves focus only when it changes what that tab's seat can act on: it hands the seat a decision, takes one away, or closes one of its drafts. Focus goes to the new decision, else `#turn-status`. The next discarder's tab focuses `#discard-brick`, and after the last discard the roller's tab focuses `#placement-target`. A tab whose seat has nothing new keeps its focus. While the tab's own action awaits the room, the room's answer moves focus instead, on acceptance and on rejection. A discard's typed counts survive until this seat no longer owes the discard. The log names the roll (`Seat X rolled a + b = n.`), placements, discards and thefts as counts (`Seat X stole 1 card from seat Y.`), robber moves, and turn changes.

Purchases depend on random resources before seven. Report each road, settlement, city, and doubled-production path as observed or blocked. A seven pass does not pass an unobserved purchase.

`verify-online.mjs` (journey `parity`) rolls, discards and moves the robber by keyboard and records each tab's `document.activeElement`. `verify-online.mjs` (journey `setup`) plays real rolls until a seven in both a four-seat room (keyboard robber) and a three-seat room (canvas robber), asserts that no card count changed on the seven, discards in each owing tab, and ends the turn.

Online Story and Scene tests drive a fake room with fixed dice and validated Game fixtures. Renderer fixtures at `/test/board.html` and `/test/pieces.html` prove adapter input, cities, and textures. These are labeled fixtures, separate from public play. Production has no forced-dice or model-mutation control. The room never stores a pending or failed draw, so dice and theft failure and retry have no public path; `apps/server` room-state tests pin that every draw resolves before a state is stored.

## Construction victory

Read each seat's points, continuous road length, and Longest Road badge after construction. At five connected roads require the two-point award. Extend a challenger to tie and verify the incumbent retains it. A settlement can cut a road and change ownership. At ten points on the active seat's turn require the winner announcement in every tab, focus on `#turn-status` in the winner's tab, no trade, build or turn controls, and no board targets. Off-turn ten points wait until turn entry. A full room game to victory is in [full-game acceptance](full-game.md).
