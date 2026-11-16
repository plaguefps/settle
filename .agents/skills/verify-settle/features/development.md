# Development-card controls

Use the parent launch, doctor, native input, recording and cleanup procedures. Play runs in a room with three or four seats and a deck the room shuffles. Plan initial settlements for ore, wool and grain. Accumulate actual resources through real dice, public trades and maritime exchanges. Never force dice or inspect private engine state.

## Purchase and hand

Only the acting seat's tab has **Buy development card** (`#buy-development`) and `Reveal seat X development hand` (`#reveal-development`); no other tab ever shows held kinds. The button's availability, cost and deck count come from the engine. Record the before/after resource hands and deck count. A purchase logs `Seat X bought a development card.` in every tab and never names the card; the buyer's tab adds `Reveal your hand to inspect it.` Default seat summaries and the board must not contain held kinds.

`#reveal-development` reveals the acting seat's ready and bought-this-turn kinds. Select it again to hide them. Bought action cards have no Play control. Victory points are informational. The hand stays revealed while it is this seat's running turn. A Year of Plenty or Monopoly choice survives any view that still offers that play; when an offer reaches this seat it closes, the turn status says `Your monopoly choice closed because seat B offered you a trade.`, and focus moves to `#trade-close-recipient`.

## Effects

Card effects run in the acting seat's tab. Every tab logs `Seat X played <card>.` with no resource.

- **Play knight** commits a ready Knight. Focus moves to `#placement-target`, labeled **Robber hex target**. Follow the normal-turn robber and theft journey. Before-roll play resumes at `#roll`; after-roll play retains the real dice and resumes at `#maritime-pair`. Knight does not require discards.
- **Play road-building** focuses `#placement-target`, labeled **Free road target**. Select an edge and confirm **Place free road**, or click its real canvas marker. Record the newly projected second targets. A second legal road is mandatory. Ordinary roll, build-kind, trade and end-turn controls are absent. Completion focuses Roll or the actions selector according to retained timing.
- **Choose year-of-plenty** and **Choose monopoly** open `#development-choice`, an accessible native selector containing executable engine choices. Opening focuses it. Edits retain focus. **Play selected card** submits the captured choice. **Cancel card choice** spends no card or revision and returns focus to the opener, `#development-open-play-<card>`. Old edits/submissions after cancel must not change current state.

The summaries show played Knights, Largest Army, road length, Longest Road and public points. On victory `#turn-status` receives focus and announces exact total and hidden VP contribution. No robber, second-road or random continuation may follow a winning intermediate step.

## Evidence boundaries

Record every public card effect as observed or unobserved. A random deck does not guarantee coverage. Online Scene tests in `apps/web/src/online-play.scene.test.ts` cover every effect against a fake room, and real Pixi scene tests cover captured free roads, equal clones, first-road target replacement, skipped projections, gesture cancellation and reset. These do not count as public purchases or natural victory. The renderer runner covers adapter resize and native pointer behavior.

`verify-online.mjs` (journey `parity`) plays Year of Plenty by keyboard through choose, cancel and play, and records `document.activeElement` at each step. `verify-online.mjs` (journey `game`) buys and plays cards through public controls in a full room game and reports which kinds it played. Follow the [full-game acceptance map](full-game.md) for a new run and the bounded evidence record. A prior recording or fixture victory never passes a new public journey.
