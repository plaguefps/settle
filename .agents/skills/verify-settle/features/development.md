# Development-card controls

> Hot-seat at `/` goes away in a later PR (M7-3). Use the online section below for new runs.

Use the parent launch, doctor, native input, recording and cleanup procedures. Public play starts at `/` with three or four seats and a randomized deck. Plan initial settlements for ore, wool and grain. Accumulate actual resources through real dice, public trades and maritime exchanges. Never force dice or inspect private engine state.

## Purchase and hand

During actions, `#buy-development` is the **Buy development card** button. Its availability, cost and deck count come from the engine. Record the before/after resource hands and deck count. The log says only that a card was purchased. Default seat summaries and the board must not contain held kinds.

`#reveal-development` reveals the active seat's ready and bought-this-turn kinds. Select it again to hide them. Bought action cards have no Play control. Victory points are informational. Accepted actions, handoff, restart, count changes and new board conceal the hand and invalidate choices.

## Effects

- **Play knight** commits a ready Knight. Focus moves to `#placement-target`, labeled **Robber hex target**. Follow the normal-turn robber and theft journey. Before-roll play resumes at `#roll`; after-roll play retains the real dice and resumes at `#maritime-pair`. Knight does not require discards.
- **Play road-building** conceals the hand and focuses `#placement-target`, labeled **Free road target**. Select an edge and confirm **Place free road**, or click its real canvas marker. Record the newly projected second targets. A second legal road is mandatory. Ordinary roll, build-kind, trade and end-turn controls are absent. Completion focuses Roll or the actions selector according to retained timing.
- **Choose year-of-plenty** and **Choose monopoly** open `#development-choice`, an accessible native selector containing executable engine choices. Opening focuses it. Edits retain focus. **Play selected card** submits the captured choice. **Cancel card choice** spends no card or revision and returns focus to the opener. Old edits/submissions after cancel or reset must not change current state.

The summaries show played Knights, Largest Army, road length, Longest Road and public points. On victory `#turn-status` receives focus and announces exact total and hidden VP contribution. No robber, second-road or random continuation may follow a winning intermediate step.

## Evidence boundaries

Record every public card effect as observed or unobserved. A random deck does not guarantee coverage. The visibly labeled `/test/development.html` page supplies deterministic full-card app fixtures and separate winning VP, Knight and road entries. Fixture controls use the production app and engine but do not count as public purchases or natural victory. Scene tests cover these same controls. The test-only `apps/web/test/development-board.ts` exports `verifyFreeRoadGestures` for the labeled browser fixture. It emits synthetic Pixi pointer events only on isolated test scene objects and returns assertion receipts for clones, newly legal second edges, skipped snapshots, resize cancellation and reset. These are fixture boundary checks, not native public input. Real Pixi scene tests also cover captured free roads, equal clones, first-road target replacement, skipped projections, gesture cancellation and reset. Existing renderer runner covers adapter resize and native pointer behavior.

Milestone five's local acceptance passed at `011f41f777d2e31cc688f3c008212f63fa21fdf1` through an independently audited native three-seat setup-to-ten game. That game observed purchases, ready Knights, hidden-point scoring, and own-turn victory. Earlier PR 210 public play observed both Road Building stages and four-seat purchases. Year of Plenty, Monopoly, Largest Army, and rare timing retain separately labeled deterministic coverage. Follow the [full-game acceptance map](full-game.md) for a new run and the bounded evidence record. A prior recording or fixture victory never passes a new public journey.

## Online

Only the acting seat's tab has **Buy development card** and `Reveal seat X development hand`; no other tab ever shows held kinds. Card effects run in that tab: the Knight's robber and victim, both free roads, and the Year of Plenty and Monopoly selectors. Choosing Year of Plenty or Monopoly moves focus to `#development-choice`, and Cancel returns it to the opener, `#development-open-play-<card>`. Every tab logs `Seat X played <card>.` with no resource. A purchase logs `Seat X bought a development card.` in every tab and never names the card; the buyer's tab adds `Reveal your hand to inspect it.` `verify-online.mjs` (journey `parity`) plays Year of Plenty by keyboard through choose, cancel and play, and records `document.activeElement` at each step. `verify-online.mjs` (journey `game`) buys and plays cards through public controls in a full room game and reports which kinds it played. Online Scene tests in `apps/web/src/online-play.scene.test.ts` cover every effect against a fake room.
