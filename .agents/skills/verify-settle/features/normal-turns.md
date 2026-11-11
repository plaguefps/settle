# Normal turns

Enter through a completed three-seat or four-seat setup at `/`. Read `#turn-status`, each seat hand, supplies, and bank. Start a recording before input. Use only native controls and real random dice in public play.

1. Require seat A awaiting roll and focus on **Roll dice**. Click it once. Pending dice has no actionable roll, build, or end-turn control.
2. Read both dice and their total. On a non-seven, compare each hand and bank with matching occupied hexes. Settlements claim one and cities two. Resource shortages follow the engine. Capture before and after counts.
3. Choose road, settlement, or city through **Build piece**. Costs come from BuildingCosts. Selector options and board markers represent the same engine attempts. Record an available target, confirm with keyboard or native marker, and compare payment, remaining supply, ownership, and building kind. City replaces its settlement at the same vertex and returns settlement supply.
4. Click **End turn** and require the next seat's focused **Roll dice**. Observe a complete rotation when random play permits.
5. A seven grants no resources. Require the milestone-three discard and robber explanation, no Roll, Build, or End turn action, and an available **Restart setup**. Capture this pause, then restart. Do not reroll seven or inject dice.

Public purchases depend on random resources before seven. Report each road, settlement, city, and doubled-production path as observed or blocked. A seven pass does not pass an unobserved purchase.

Story and Scene tests resolve deterministic dice commands and use validated Game fixtures. Renderer fixtures at `/test/board.html` and `/test/pieces.html` prove adapter input, cities, and textures. These are labeled fixtures, separate from public play. Production has no forced-dice or model-mutation control.
