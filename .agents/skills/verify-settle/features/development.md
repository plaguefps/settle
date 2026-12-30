# Development-card controls

Use the parent launch, doctor, native input, recording and cleanup procedures. Play runs in a room with three or four seats and a deck the room shuffles. Plan initial settlements for ore, wool and grain. Accumulate actual resources through real dice, public trades and maritime exchanges. Never force dice or inspect private engine state.

## Purchase and hand

Every tab lists its own seat's cards beside its resources (`[data-slot=development-cards]`), on and off turn. Every card is a button (`#card-<kind>`, or `#card-<kind>-new` when bought this turn) that opens `#card-reader`: what the card does, and `Play Knight` (`#play-knight`) when it may be played now. Otherwise it says why not. One bought this turn is muted and reads `Next turn`. The words stay open while the others play, and close with **Close** (`#card-close`), Escape, a drag down on a phone, a trade, a chosen piece, or a change of what this seat's turn asks. The cards cannot be opened during a discard or a choice of victim. No tab ever shows another seat's kinds, only the count of backs at that seat's place. The pile nobody has bought lies in the bank (`[data-pile=development]`) with how many are left. The card beside the pieces shows its cost, and is a button (`#buy-development`) in the acting seat's tab only. Record the before/after resource hands and each tab's listed cards. A purchase logs `You bought a Knight` to the buyer, the newest line of its log, and `Blue bought a development card` to everyone else.

A new room view drops an open card choice; the cards stay listed.

## Effects

Open the card first, then press its Play button.

Card effects run in the acting seat's tab. Every tab logs who played which card, such as `Blue played Monopoly on ore`, and then the cards it brought: `Blue got 2 ore` for a Year of Plenty, or for a Monopoly a line for each hand it took from, `Blue took 2 ore from you`.

- **Play Knight** (`#play-knight`) marks the hexes the robber may go to, and focus moves to `#board-targets`. Follow the normal-turn robber and theft journey. Before-roll play resumes at `#roll`; after-roll play keeps the real dice and resumes at `#actions`. Knight does not require discards.
- **Play Road Building** (`#play-road-building`) marks the free roads. Click one, then one of the newly marked second ones. A second legal road is mandatory, and no other action is offered until it is placed.
- **Play Year of Plenty** and **Play Monopoly** open `#card-choice`, five resource buttons (`#choose-<resource>`) with those the bank cannot give disabled. Monopoly plays on the first press and Year of Plenty on the second; a right click on the first card picked takes it back. **Keep the card** (`#choose-cancel`) or Escape spends nothing and returns focus to the card.

Each place shows points, played Knights and longest road, and either award by name. Your own points include your Victory Point cards; nobody else sees those until you win. On victory `#turn-status` receives focus and announces exact total and hidden VP contribution. No robber, second-road or random continuation may follow a winning intermediate step.

## Evidence boundaries

Record every public card effect as observed or unobserved. A random deck does not guarantee coverage. Scene tests in `apps/web/src/app/game.scene.test.ts` cover every effect against a fake room, and `apps/web/src/canvas/svg-board.test.ts` covers SVG board rendering. These do not count as public purchases or natural victory.

`verify-rooms.mjs` (journey `parity`) plays Year of Plenty by keyboard through choose, cancel and play, and records `document.activeElement` at each step. Around a purchase it asserts that only the buyer's listed hand grows, and that the buyer's tab still lists it after ending the turn. `verify-rooms.mjs` (journey `game`) buys and plays cards through public controls in a full room game and reports which kinds it played. Follow the [full-game acceptance map](full-game.md) for a new run and the bounded evidence record. A prior recording or fixture victory never passes a new public journey.
