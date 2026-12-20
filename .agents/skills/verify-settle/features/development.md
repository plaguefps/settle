# Development-card controls

Use the parent launch, doctor, native input, recording and cleanup procedures. Play runs in a room with three or four seats and a deck the room shuffles. Plan initial settlements for ore, wool and grain. Accumulate actual resources through real dice, public trades and maritime exchanges. Never force dice or inspect private engine state.

## Purchase and hand

Every tab lists its own seat's cards beside its resources (`[data-slot=development-cards]`), on and off turn. A card it may play now is a button, `Play Knight`; one bought this turn is tagged `next turn`; a Victory Point is plain text. No tab ever shows another seat's kinds, only the count in that seat's card. **Development card** (`#buy-development`) shows its cost or `none left`, and is in the acting seat's tab only. Record the before/after resource hands and each tab's listed cards. A purchase logs `You bought a Knight` to the buyer, the newest line of its log, and `Seat X bought a development card` to everyone else.

A new room view drops an open card choice; the cards stay listed.

## Effects

Card effects run in the acting seat's tab. Every tab logs who played which card, such as `Seat X played Monopoly`, and each seat then reads what its own hand gained or lost: `You got 3 ore`, `Seat X took all your ore (2)`.

- **Play Knight** (`#play-knight`) marks every other hex for the robber, and focus moves to `#board-targets`. Follow the normal-turn robber and theft journey. Before-roll play resumes at `#roll`; after-roll play keeps the real dice and resumes at `#actions`. Knight does not require discards.
- **Play Road Building** (`#play-road-building`) marks the free roads. Click one, then one of the newly marked second ones. A second legal road is mandatory, and no other action is offered until it is placed.
- **Play Year of Plenty** and **Play Monopoly** open `#card-choice`, five resource buttons (`#choose-<resource>`) with those the bank cannot give disabled. Monopoly plays on the first press and Year of Plenty on the second. **Cancel** or Escape spends nothing and returns focus to the card.

The seat cards show played Knights, road length, points, and either award by name. Your own points include your Victory Point cards; nobody else sees those until you win. On victory `#turn-status` receives focus and announces exact total and hidden VP contribution. No robber, second-road or random continuation may follow a winning intermediate step.

## Evidence boundaries

Record every public card effect as observed or unobserved. A random deck does not guarantee coverage. Scene tests in `apps/web/src/app/game.scene.test.ts` cover every effect against a fake room, and real Pixi scene tests cover equal clones, skipped projections and reset. These do not count as public purchases or natural victory. The renderer runner covers adapter resize.

`verify-rooms.mjs` (journey `parity`) plays Year of Plenty by keyboard through choose, cancel and play, and records `document.activeElement` at each step. Around a purchase it asserts that only the buyer's listed hand grows, and that the buyer's tab still lists it after ending the turn. `verify-rooms.mjs` (journey `game`) buys and plays cards through public controls in a full room game and reports which kinds it played. Follow the [full-game acceptance map](full-game.md) for a new run and the bounded evidence record. A prior recording or fixture victory never passes a new public journey.
