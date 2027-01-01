# Complete a room game

Use this map to verify one uninterrupted three-seat room game, from initial placement through an actual own-turn victory at ten or more points. Use the parent skill's launch, doctor, native preview input, recording, and cleanup procedures, and [the room map](room.md) for the stack and one tab per seat. Four-seat and individual input-path checks remain separate journeys.

A room game runs on `vpr dev` with one browser context, and so one cookie jar, per seat. A second tab in the same jar opens as the seat that jar already holds, with no join step. The room refuses a connection with 409 `ambiguous-seat` only when one jar holds cookies for two different seats of the room. With preview tools, give each seat its own `*.localhost` host. Follow the steps below in the tab whose seat must act; only that tab has controls. No tab shows another seat's hand or held cards. The room rolls dice, shuffles the deck, and draws thefts, so nothing in a tab can force or replay them.

## Preserve the session and evidence

Start recording before the first placement. Keep continuous video through the winning action and terminal capture. If recording requires segments, preserve every contiguous segment and record the joins without resetting the game. Keep an append-only structured transcript of every native action and its result. Screenshots supplement the transcript and video.

Use only `preview_act` for input, with current snapshot refs or confirmed public selectors. Read-only DOM collection may capture rendered text, labels, options, and focus. Do not inspect model state, deck order, custom-element projections, or private engine objects. Each seat may read its own listed development hand. Do not use fixtures, injected events, or a new room to escape unfavorable dice or cards. The room's dice and once-shuffled deck determine this run.

Record exact HEAD, worktree and dirty state, command, runtime versions, ports, stack process group, doctor results, room code, and owned tab and recording IDs. Maintain a checkpoint outside the checkout with the current public state and next actions so an interruption can resume the same session.

## Build production and reach ten

1. Complete [initial placement](initial-placement.md) in A, B, C, C, B, A order. Choose only current legal targets. Favor frequent ore and grain numbers for cities, with wool for development cards and access to lumber and brick for expansion. Record adjacent numbers, terrain, touching roads, and immediate second-settlement grants.
2. Follow [normal turns](normal-turns.md) with real dice. Before and after each roll, compare each seat's resources in its own tab and every card count against occupied matching hexes, city production, and the live robber. Record both dice and the active seat. Resolve every rolled seven fully, including every owing seat's discard, in any order, live movement, the choice of victim if there is one, and any random theft, before ordinary actions resume.
3. Use [player trades](trading.md#players) to pool useful resources through legal cooperative trades. One participant must be active. Enter both sides and require explicit acceptance. Record exact transfers. Use [bank and port exchanges](trading.md#bank-and-ports) when affordable, recording the actual displayed rate and payment. An available rate alone is not an executed exchange.
4. Buy actual roads, settlements, and city upgrades from public legal targets. Record costs and targets. Cities increase production and return settlements to supply. Build a continuous route toward Longest Road when practical. Re-read public road length, award ownership, and points after each relevant build.
5. Follow [development controls](development.md). Purchase with one wool, one grain, and one ore. Record the payment. Read the active seat's listed hand to plan. Play ready action cards when useful, respecting the one-action-card allowance and retained roll timing. Record a ready action-card play as observed only after its effect completes or victory ends it.
6. Continue legal turns, trades, builds, and card use until a seat wins on its own turn. Do not stop at an arbitrary turn count or partial score. Aim to observe paid construction, an accepted trade, a development purchase, and a ready action-card play. Random decks do not guarantee every effect. If victory occurs before one of these paths, report that path as unobserved. A genuine blocking defect requires an exact native reproduction and preserved state evidence.

For every effect, use the currently projected controls rather than reconstructing legal choices. The implementation's forced second Road Building placement, automatic finish when continuation is impossible, Plenty's exact `min(2, total bank cards)`, and immediate victory during an effect are policy inferences. They are not publisher-confirmed wording. See the [engine reference](../../../../packages/game-engine/README.md#development-cards-and-initialization) for the implemented contract.

## Account for every transition

For each action preserve before/after hands, selected target and cost, active seat, status, dice, public scores, road lengths, awards, and played Knights. The bank's counts are in `[data-slot=bank]`. Keep hidden kinds separate and record them only from the owning seat's own tab or the final announcement. The app's bounded log cannot replace this transcript.

Check each resource independently. Each tab shows card counts only for the other seats, so track each seat's resources from its own tab and check every displayed count. Setup grants, production, discards, purchases, and maritime trades move cards between bank and hands. Bilateral trades and theft move cards between hands without changing the bank. Preserve a rerunnable read-only ledger audit and its results outside the checkout. Investigate mismatches against the captured transitions rather than filling gaps with assumed state.

## Capture the winning action

Before the likely winning action, save the active seat, public points, hidden contribution listed in the active seat's tab, hand, selected target, expected cost, and award ownership. Submit the actual native action and save its result.

Require the final announcement in every tab to identify the winner, exact total, and hidden contribution. Recalculate the total from settlements, cities, both awards, and hidden VP. Compare the winning payment and resulting hand and board. The final score lists every seat, the winner first. Check focus on `#turn-status` in the winner's tab, no actionable roll, build, trade, development, or robber controls in any tab, and zero legal board targets. No remaining robber or free-road step may follow a winning intermediate step. Board inspection remains available.

Preserve the terminal board. Run the final doctor. Stop and copy recording files before closing owned tabs and stopping the stack. Retain `report.md`, transcript, complete video per seat, key screenshots, ledger audit and results, launch identity, doctor output, and the stack stop record outside the checkout. A new run passes only on its own observed victory and evidence. Prior recordings and fixture wins cannot pass it.

## Accepted evidence and its limits

Milestone five's acceptance ran on the local hot-seat mode, since removed, and passed independent cross-model audit at `011f41f777d2e31cc688f3c008212f63fa21fdf1`. The retained local evidence is under `/home/angel/.t3/artifacts/settle-base-game/`. Primary files are `final-public-game/run-02/report.md`, `transcript.jsonl`, `complete-game.mp4`, `audit-ledger.py`, `ledger-audit.json`, and `cleanup.txt` in that run directory. `final-audit.md` and `final-audit-coordinator-review.md` record the independent verdict and its qualifications. These are local artifacts, not hosted repository attachments.

That uninterrupted native three-seat game used 64 real rolls, ten accepted bilateral trades, three 4:1 exchanges, three card purchases, two ready Knight plays, and twelve sevens. Seat A won on turn 64 by upgrading `v:1:-1` to a city for two grain and three ore. Three cities × two points + one settlement + Longest Road's two points + one hidden VP = ten. The terminal announcement received focus and game controls disappeared. The public-ledger audit checked 663 before/after ledgers with no conservation failures.

Coverage remains bounded:

- This game observed setup, production, paid roads and settlements, city upgrades, Longest Road acquisition, trades, purchases, ready Knights, seven resolution, hidden scoring, and own-turn victory.
- It did not observe Road Building, Year of Plenty, Monopoly, Largest Army, road ties or cuts, four seats, or executed 3:1 or 2:1 exchanges. Earlier [PR 210](https://github.com/PlagueFPS/settle/pull/210) public browser evidence observed both Road Building stages and four-seat purchases. Milestone four public evidence observed 3:1 and 2:1 execution.
- [Engine development tests](../../../../packages/game-engine/src/development.test.ts), [game tests](../../../../packages/game-engine/src/game.test.ts), and labeled Story, Scene, and browser fixtures separately cover rare effects and boundaries. Year of Plenty, Monopoly, Largest Army, award ties and cuts, rare timing, shortages, entropy failures, and revision bounds retain deterministic coverage. Fixture actions never count as public observations.
- The independent media review inspected container structure and timestamps, without full codec or frame decoding. A sibling launch failed before gameplay because dependencies were missing. The accepted run passed doctor after installation and never reset.

That acceptance established complete play of the rules within milestone five's scope. It does not establish formal correctness, exhaustive UI or device coverage, room play, persistence, recovery, or production deployment.

## Scripted driver

`apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=game` is the scripted driver for this journey. It creates a room, joins B and C by the invite link in their own contexts, sets 7 points to win with the lobby's slider so that the game is about half as long, places setup at the highest-pip legal targets, and then plays real rolls through the page's own controls only, with each piece clicked on the board: builds cities, settlements, and roads at projected targets, buys and plays development cards, makes bank and port exchanges, resolves every seven in the owing tabs, and ends turns. It stops at the first win, then requires every tab to name the same winner and total, focus on `#turn-status` in the winner's tab, no turn controls or targets in any tab, a final score, one hand per tab, and no place named in any log. Then one extra tab goes home from the final score and stays there, the host plays again, and every tab must reach the lobby of the same new room with the same names and rules. It records one JSON line per action, a video per seat with `ROOM_VIDEO=1`, and screenshots every ten turns. It does not negotiate between players. Report negotiation from the [trading map](trading.md#players).

```sh
ROOM_VIDEO=1 ROOM_EVIDENCE="$RUN" vpr test:chromium game
```

