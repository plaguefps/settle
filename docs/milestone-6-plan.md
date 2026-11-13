# Milestone 6 plan: private online games

Friends create a private room, join by invite link, and finish a game from separate browsers. A `GameRoom` Durable Object owns the game, the randomness, and every action. The rule the program enforces is that a client receives only its own seat's view. No server snapshot and no other seat's hidden cards ever cross the wire. The work lands as three stacked PRs in this order: M6-1 (per-seat engine view), M6-2 (protocol, backend worker, and `GameRoom`), M6-3 (online web client).

## How to read this

- **Program goals.**
  - Two to four browsers complete a base game through one `GameRoom`, with the server as the only rule authority.
  - Done when the non-interference test passes, a two-browser game reaches victory on the local worker, and no frame sent to a seat contains another seat's hand, development cards, or the deck order.
- **Scope.** Three PRs. In scope: per-seat projection, wire schemas, Alchemy stack, backend worker, `GameRoom`, guest seat cookies, online client, local two-browser proof. Out of scope: accounts, turn timers, disconnect policy, spectators, bots, a Cloudflare deploy, and removal of local hot-seat.
- **Risk tier.** Tier 2. The change adds a network authority and a privacy boundary, and it depends on a beta of Alchemy. Nothing is deployed and no user data exists yet.
- **Execution playbook.** `playbooks/autopilot-stack.md`
- **Trunk.** `effect-rewrite`. Every mention of trunk in this plan means that branch.
- **Rules.** No rebase after merge prep. Re-run Step 3 after any rebase or retarget. Every verified PR carries its verdict in the PR body.

## Program checklist

### Arm the program

- [ ] State the protocol and this plan to the operator, then stop. Start execution only on the operator's explicit go.
- [ ] Read these at program start. Re-read them at every tick.
  - [ ] `~/.claude/skills/poteto-mode/playbooks/autopilot-stack.md`
  - [ ] `~/.claude/skills/swarm/SKILL.md`
  - [ ] `git show origin/effect-rewrite:.agents/skills/verify-settle/SKILL.md`
  - [ ] `~/.claude/skills/poteto-mode/playbooks/opening-a-pr.md`
  - [ ] `git show origin/effect-rewrite:.agents/skills/foldkit/SKILL.md` and `~/.claude/skills/effect/SKILL.md`
  - [ ] `git show origin/effect-rewrite:AGENTS.md`
- [ ] On the operator's go, create an hourly audit with `schedule_task` and `schedule: {"type":"interval","everyMs":3600000}` with the tick prompt below. Never leave the cadence to memory.
- [ ] Use this tick prompt, verbatim. "Re-read the execution playbook from trunk. Audit the operation against it and fix drift in this tick. Probe every active lane and judge progress by side effects only. Stand down a stuck lane and dispatch its replacement now. Then post a short status message to the operator in chat only when the audit found a tracked change that no earlier status message reported, such as a PR opened, a code-ready head, a round launched or closed, a verdict, a merge, a stuck agent and the action taken, a blocker added or cleared, or a decision only the operator can make. Name every such change and nothing else. Do not repeat a table, the merged list, or an unchanged blocker. If the audit found none, end the turn with no reply text. Either way, log this tick's row in your decision trail. The row names the items reported, or none."
- [ ] On the operator's hold or stand-down, send every owner a zero-writes order at once.

### Spawn owners

- [ ] Spawn one owner per PR with the full lifecycle the execution playbook names.
- [ ] Follow this dependency graph. The stack is linear. Base each PR on its parent branch.
  - [ ] M6-1 is first. It branches from `effect-rewrite`, the project trunk. GitHub's default branch `main` holds the old codebase.
  - [ ] M6-2 after M6-1.
  - [ ] M6-3 after M6-2.
- [ ] Hold the file boundaries.
  - [ ] M6-1 touches only `packages/game-engine/**`, `apps/web/src/**`, `apps/web/test/**`, and `.agents/skills/verify-settle/**`.
  - [ ] M6-2 touches only `packages/protocol/**`, `apps/server/**`, `infra/**`, `apps/web/src/worker.ts`, root and workspace manifests, the lockfile, and `AGENTS.md`.
  - [ ] M6-3 touches only `apps/web/**`, `.agents/skills/verify-settle/**`, `docs/**`, and `AGENTS.md`.
- [ ] Hold the review gate. M6-1 and M6-3 change an interaction. They wait for the operator's review in chat with screenshots and a video before merge.
- [ ] Never run `alchemy deploy`. Every stack run uses `alchemy dev` or the test harness in dev mode. A cloud deploy needs the operator's explicit go.

### PR mechanics, for every PR

- [ ] Resolve the forge once. Default to `gh`; if `command -v origin` succeeds and Origin can resolve the repository, use `origin pr` for every PR operation. Record any fallback to `gh`. Never require `gt`.
- [ ] Open the PR ready, never draft, per **Opening a PR**. Use the run's built-in PR tool when it has one, else `origin pr create --status open --base <base-branch>` or `gh pr create --base <base-branch>` according to the resolved forge. A stack child targets its parent branch.
- [ ] Run `vp check --deny-warnings` and `vpr test` once before the PR-facing push. Push with hooks on.
- [ ] Run `/unslop` before each commit and `/no-comments` before review.
- [ ] Triage every Bugbot and security-reviewer comment per `~/.claude/skills/poteto-mode/references/bugbot-triage.md`.
- [ ] Rebase onto current trunk before the code-ready report and babysit. Keep that merge base in fix rounds. Rebase again only at merge prep, on a `git merge-tree` conflict with trunk, on a CI failure that comes from a change on trunk, or when a known concurrent change to the same files lands.

### Verdict and merge, for every PR

- [ ] A full swarm runs once, at the code-ready head. Another full swarm runs only for new behavior, a redesign, or a large new diff. A rebase, a merge-conflict resolution, or a minor fix gets a single verifier at the new head, and a wording-only change gets none. Run each full swarm per `~/.claude/skills/swarm/SKILL.md`. The operator shrank the swarm on 2026-11-13, after fourteen parallel lanes exhausted the usage limit and drove host load to 90. Never run more than two delegated agents at once. The root runs the gates inline on a clean install. Independent workers run only the privacy-critical live lanes, which are lanes 4, 5, 6, and 8 for M6-1, lanes 3, 5, 6, and 8 for M6-2, and lanes 5, 6, 7, and 8 for M6-3. One worker may run two lanes that share a game. The owner runs the other six live lanes as its own verification and attaches the evidence, and the report labels those as owner-verified. One independent perf lane runs the PR's **Verify, perf** block. Two audit lanes, each with its own focus, read the diff and the receipts and distrust the PR body. One audit lane on every PR reads only for hidden information reaching a client. The root audits the receipts in the merge-ready report before the verdict.
- [ ] Judge every finding by the execution playbook's blocking rule. The verdict is clean when none blocks. A failure on trunk behavior in a lane marked `Regression lane against trunk.` is recorded against trunk and does not block the PR. A new head gets a fresh verdict, except for results that stay valid under the patch-id rule in `playbooks/shipping.md`.
- [ ] Do not merge. Hand each verified PR to the operator with its verdict in the PR body. The operator lands the stack bottom-up. A PR whose patch-id is unchanged since its verdict keeps that verdict, per `playbooks/shipping.md`.

### Boot recipe, for every live lane

Each live lane is a delegated worker at the PR head. Use `delegate_task` with `isolation: "worktree"` for a lane that needs its own worktree. Drive browser surfaces through `preview_*`.

- [ ] `git fetch origin <head-branch> && git checkout <head SHA>`.
- [ ] Run `vp install --frozen-lockfile`.
- [ ] For hot-seat lanes, launch with `.agents/skills/verify-settle/scripts/instance.py launch "$RUN"` and pass the skill's doctor step.
- [ ] For online lanes, run `alchemy dev --no-input` from the checkout root on a free port and wait for `Done:` in its log. Confirm every resource logs `(local)`.
- [ ] Deliver browser input only through `preview_act`. Deliver socket input only through the probe script the PR adds. Read-only diagnostics are `preview_snapshot`, `preview_evaluate`, and the dev log.
- [ ] Save every screenshot or transcript to `/tmp/swarm-<pr-id>/worker-<n>/<slug>.<png|json>` and return the paths with the report.
- [ ] Stop the processes the lane started.

## Give each seat its own view of the game (M6-1)

**Depends on.** None.

**Files.**

- [ ] Edit `packages/game-engine/src/game.ts`.
- [ ] Edit `packages/game-engine/src/index.ts`.
- [ ] Create `packages/game-engine/src/player-view.test.ts`.
- [ ] Edit `packages/game-engine/README.md`.
- [ ] Edit `apps/web/src/main.ts`, `view.ts`, `turn-view.ts`, `trade-view.ts`, `development-view.ts`, and `session-view.ts`.
- [ ] Edit the affected `apps/web/src/*.test.ts` and `apps/web/test/*` fixtures.
- [ ] Edit `.agents/skills/verify-settle/features/*.md` where a journey reads an opponent's hand.

**Build.**

- [ ] Add the `PlayerView` schema in `game.ts`. The viewer's seat carries its full hand and its ready and new development cards. Every other seat carries `handCount` and `developmentCount` only. The view has no deck order, no entropy-pending or entropy-failed states, and no hidden victory points before the game ends.
- [ ] Add `projectFor({ game, viewer })` in `game.ts`. It returns executable attempts only when `viewer` may act. That covers the active seat, the current discard actor, and both trade participants.
- [ ] Keep trade offers and discard counts public to all seats. Keep a stolen card's identity out of every view. The thief and victim see it only as the change in their own hands.
- [ ] Add a `PlacementView` for setup the same way, or confirm in the PR body that `projectSetup` exposes nothing hidden.
- [ ] Move the web UI onto `PlayerView`. Hot-seat calls `projectFor` with the viewer set to the seat that must act.
- [ ] Delete `projectLocalDevelopment` and `LocalDevelopmentView`. Keep `projectGame` unexported from the package index if any internal caller remains, else delete it.

**You see.**

- [ ] In hot-seat play, opponent panels show a card count where they showed five resource numbers. The acting seat's panel still shows its full hand.
- [ ] `vpr test` prints the new `player-view` suite passing.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `player-view.test.ts` gains the non-interference property. For generated games and each viewer V, replace every other seat's hand with a different hand of the same size, permute the deck, and swap other seats' development cards for others of the same count. Assert that the encoded view for V is byte-identical. Run `vpr @settle/game-engine#test`.
- [ ] `player-view.test.ts` gains the capability cases. A non-acting viewer's view holds no executable attempt. The discard actor, the trade recipient, and the proposer each hold exactly their own.
- [ ] `player-view.test.ts` gains the terminal case. Hidden points appear for all viewers only once `progress.kind` is `finished`.
- [ ] The existing engine, Story, and Scene suites pass. Run `vpr test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes at the PR head, per the boot recipe. Independent workers on the `swarm workers` role in `pstack-models.md` run the four lanes the swarm rule names. The owner runs the rest.

- [ ] Lane 1. Regression lane against trunk. Run the normal-turns journey from setup through one roll, one road, and end turn at trunk and head. Save `normal-turn-trunk.png` and `normal-turn-head.png`. Pass when both reach seat B awaiting roll with the same board and log.
- [ ] Lane 2. Three-seat initial placement by keyboard. Save `placement-keyboard.png`. Pass when setup hands off to seat A awaiting roll.
- [ ] Lane 3. Four-seat initial placement by pointer. Save `placement-four.png`. Pass when four seat panels show and seat A awaits roll.
- [ ] Lane 4. After a production roll, read every seat panel. Save `opponent-counts.png`. Pass when only the acting seat shows per-resource numbers and each other seat shows one count equal to its true hand size.
- [ ] Lane 5. End turn and read the panels again. Save `viewer-rotates.png`. Pass when the full hand shown moves to the new acting seat and the previous seat shows a count.
- [ ] Lane 6. Roll or fixture a seven with a discard owed by a non-active seat. Save `discard-actor.png`. Pass when the discard editor shows the discarding seat's hand and no other seat's.
- [ ] Lane 7. Move the robber and steal. Save `theft.png`. Pass when the log names thief and victim and no resource, and both counts change by one.
- [ ] Lane 8. Propose, counter, and accept a trade. Save `trade.png`. Pass when both participants' hands change by the stated terms and the bank is unchanged.
- [ ] Lane 9. Buy a development card and end turn. Save `development-count.png`. Pass when the buyer's own panel lists the card on its next turn and other seats saw only a count.
- [ ] Lane 10. Load the victory fixture. Save `victory.png`. Pass when the winner announcement shows the hidden-point total and no game action remains.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Median time of the projection work one hot-seat render needs, for a mid-game four-seat snapshot. Trunk measures `projectGame` plus `projectLocalDevelopment`, because trunk split that work across two calls. Head measures `projectFor` for the active seat, which does both. The lane also reports `projectGame` alone and `projectFor` with development attempts removed, to show where the time goes.
- [ ] Probe. A node script that loads the same fixture game at each ref and times 2,000 projections. Interleave trunk and head, six runs each, and discard the first run of each.
- [ ] Baseline. The owner records the trunk median and spread before building.
- [ ] Rule. Head median is at most trunk median plus 25 percent. Fail on any statistically significant regression beyond that.

**Review gate.**

- [ ] The operator reviews screenshots and a video of lanes 4, 5, and 6 in chat. The hot-seat screen no longer shows opponents' hands, and the operator confirms that reads correctly.

**Merge.**

- [ ] The operator squash merges with `gh pr merge <pr-id> --squash`.
- [ ] Retarget M6-2 to trunk with `gh pr edit <next-pr-id> --base effect-rewrite`.

## Run the game in a `GameRoom` behind the Foldkit worker (M6-2)

**Depends on.** M6-1.

**Files.**

- [ ] Edit `packages/protocol/src/index.ts` and `packages/protocol/package.json`.
- [ ] Create `packages/protocol/src/messages.ts`, `room.ts`, and `messages.test.ts`.
- [ ] Create `apps/server/src/durable-objects/game-room/game-room.ts` and `room-state.ts`.
- [ ] Create `apps/server/src/durable-objects/game-room/room-state.test.ts`.
- [ ] Edit `apps/server/src/index.ts` and `apps/server/package.json`.
- [ ] Create `apps/server/test/room.integ.test.ts` and `apps/server/test/probe.mjs`.
- [ ] Delete `apps/server/src/durable-objects/lobby-registry/.gitkeep` and `apps/server/src/durable-objects/user-session/.gitkeep`.
- [ ] Create `infra/alchemy.run.ts`.
- [ ] Create `apps/web/src/worker.ts`.
- [ ] Edit root `package.json`, `pnpm-workspace.yaml`, the lockfile, and each workspace manifest that pins `effect`.
- [ ] Edit `AGENTS.md`.

**Build.**

- [ ] Cherry-pick the toolchain commit from `origin/t3/game-room-architecture-1`. It adds `@foldkit/vite-plugin` to `apps/web/vite.config.ts`, aliases the web app's `vite` to Vite+, raises `effect` to 4.1.4 in every workspace, and pins `alchemy` and `@alchemy.run/cloudflare` at `2.0.0-beta.87`. After it applies, delete `node_modules` and run `vp install --frozen-lockfile` before any test.
- [ ] Add `ClientMessage` and `ServerMessage` in `messages.ts`. `ClientMessage` is `Submit { id, attempt }` for setup and turn attempts, plus the lobby commands. `ServerMessage` is `View { view }`, `Accepted { id }`, or `Rejected { id, reason }`. `View` can carry only a lobby view, a placement view, or a `PlayerView`.
- [ ] Add the HTTP contracts in `room.ts` for create room and claim seat.
- [ ] Add the `protocol -> game-engine` dependency and update the dependency direction in `AGENTS.md`. Replace its `projectGame` references with `projectFor`, which M6-1 introduced.
- [ ] Add `RoomState` in `room-state.ts` as a Schema union of `Lobby`, `Placing` with `Setup`, and `Playing` with `Game`. Add one pure `step` function from state, seat, and command to the next state or a rejection. `step` rejects any attempt whose `expected.seat` differs from the caller's seat before it calls the engine.
- [ ] Resolve entropy inside `step`'s caller. The room accepts a roll, draws two dice from `crypto.getRandomValues` with rejection sampling, and calls `resolveRoll` before it persists. Deck shuffle and theft follow the same rule. No pending state is stored or sent.
- [ ] Add the Effect-native `GameRoom` in `game-room.ts` with `Cloudflare.DurableObject`. `fetch` verifies the seat cookie against the stored seat secret hash, checks `Origin`, upgrades with a `seat:<id>` tag, stores the seat with `socket.setAttachment`, and sends that socket its view. `webSocketMessage` decodes a `ClientMessage`, runs `step`, writes the encoded `RoomState` to storage, replies to the caller, then sends each socket its own view.
- [ ] Add one `sendView(socket)` function. It reads the seat from the attachment and is the only code that writes a `View` frame.
- [ ] Add the Effect-native `Backend` worker in `apps/server/src/index.ts` with `workersDev: false`. It serves create room, claim seat, and the socket route, and forwards to `GameRoom` by room code.
- [ ] Generate room codes and seat secrets from `crypto.getRandomValues` with at least 128 bits. Store only a hash of each seat secret. Set the cookie `HttpOnly`, `Secure`, `SameSite=Strict`, and scoped to the room's path.
- [ ] Add `infra/alchemy.run.ts` with `Cloudflare.Website.Foldkit` over `apps/web`, `main` set to the forwarding entry, `env: { BACKEND: Backend }`, and `assets.runWorkerFirst: ["/api/*"]`.
- [ ] Add `apps/web/src/worker.ts`. It forwards `/api/*` to `env.BACKEND.fetch(request)` and serves assets otherwise.
- [ ] Keep the `vite` alias in `apps/web/package.json`. Without it pnpm installs a second Vite beside Vite+ and the test runner fails. See Appendix A.

**You see.**

- [ ] `alchemy dev` logs `[Backend/GameRoom] create`, `[Web/BACKEND] create`, and `Done: 2 succeeded`, all `(local)`.
- [ ] `node apps/server/test/probe.mjs` prints, for two seats, one `accepted` to the caller and one `view` per socket whose `viewer` matches that socket's seat.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `messages.test.ts` gains round-trip cases for every message variant and a case that an encoded `Game` does not decode as a `ServerMessage`. Run `vpr @settle/protocol#test`.
- [ ] `room-state.test.ts` gains the seat-authority cases. Each attempt kind submitted with another seat's token is rejected and leaves the state unchanged. A stale or duplicate submit is rejected and leaves the state unchanged.
- [ ] `room-state.test.ts` gains the lobby cases. A seat can be claimed once, a game starts only with three or four claimed seats, and a persisted state decodes back to an equal state.
- [ ] `room.integ.test.ts` runs the stack through the Alchemy test harness with `dev: true`. It connects two seats and asserts that no frame sent to seat A contains seat B's hand. Run `vpr @settle/server#test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes at the PR head, per the boot recipe. Independent workers on the `swarm workers` role in `pstack-models.md` run the four lanes the swarm rule names. The owner runs the rest. This PR has no visual surface. Each lane drives real sockets against `alchemy dev` with `probe.mjs` and saves its frame transcript as JSON.

- [ ] Lane 1. Regression lane against trunk. Trunk has no server, so record that. At head, run the hot-seat normal-turns journey through the site served by `alchemy dev`. Save `hot-seat-through-worker.png`. Pass when it reaches seat B awaiting roll, which proves the site still works behind the forwarding entry.
- [ ] Lane 2. Create a room and claim three seats over HTTP. Save `claim.json`. Pass when each claim returns a distinct seat and a fourth claim of a taken seat is refused.
- [ ] Lane 3. Connect a socket with no cookie and one with another room's cookie. Save `auth.json`. Pass when both upgrades are refused.
- [ ] Lane 4. Connect with a cross-site `Origin` header. Save `origin.json`. Pass when the upgrade is refused.
- [ ] Lane 5. Three seats play setup and two full turns. Save `turns.json`. Pass when every frame's viewer matches its socket and no frame holds another seat's resource breakdown.
- [ ] Lane 6. Seat B submits seat A's captured roll attempt during A's turn. Save `forged-seat.json`. Pass when B receives `Rejected`, no socket receives a new view, and the revision is unchanged.
- [ ] Lane 7. Seat A submits the same build attempt twice. Save `duplicate.json`. Pass when the second is rejected as stale and exactly one road exists.
- [ ] Lane 8. Idle 40 seconds, then submit. Save `hibernate.json`. Pass when all sockets stay open, the view arrives, and the revision continues from the stored value.
- [ ] Lane 9. Close seat B's socket mid-turn and reconnect. Save `reconnect.json`. Pass when the first frame after reconnect is B's current view at the current revision.
- [ ] Lane 10. Send malformed JSON, an unknown message kind, and a 1 MB frame. Save `malformed.json`. Pass when each is rejected or closes only the sender, other sockets stay open, and the state is unchanged.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Trunk has no server, so there is no trunk metric. Measure the work the diff adds. First, the time from a seat's submit to the last of four sockets receiving its view. Second, the same after a 40 second idle, which includes the wake and the state read.
- [ ] Probe. `node apps/server/test/probe.mjs --bench` against `alchemy dev` with four seats mid-game. Thirty submits per run, six runs, discard the first run.
- [ ] Baseline. None on trunk. The owner records the head numbers and spread in the PR body.
- [ ] Rule. Warm median is at most 50 ms and wake median is at most 500 ms on the local worker. These are budgets set before measurement. A miss blocks until the owner explains what limits the number.

**Review gate.** None. M6-2 is not review-gated.

**Merge.**

- [ ] The operator squash merges with `gh pr merge <pr-id> --squash`.
- [ ] Retarget M6-3 to trunk with `gh pr edit <next-pr-id> --base effect-rewrite`.

## Let friends play a room from separate browsers (M6-3)

**Depends on.** M6-2.

**Files.**

- [ ] Create `apps/web/src/connections/room.ts`.
- [ ] Delete `apps/web/src/connections/.gitkeep`.
- [ ] Edit `apps/web/src/main.ts`, `view.ts`, and `session-view.ts`.
- [ ] Create `apps/web/src/lobby-view.ts` and `apps/web/src/online.story.test.ts`.
- [ ] Create `.agents/skills/verify-settle/features/online-room.md` and edit `features/README.md` and `SKILL.md`.
- [ ] Edit `docs/roadmap.md` and `AGENTS.md`.

**Build.**

- [ ] Add a `Mode` to the web model as a union of `Local` and `Online`. `Online` holds the room code, the viewer's seat, the connection status, and the latest view. It holds no `Game` and no `Setup`.
- [ ] Add the room connection in `connections/room.ts` as a Foldkit subscription over one WebSocket. It decodes `ServerMessage` at the boundary and emits messages. It drops any view whose generation and revision are not newer than the one held.
- [ ] Send every online action as a `Submit` carrying the captured attempt from the displayed view. Do not run the engine in `Online` mode.
- [ ] Add create room and join by invite link at `/r/<code>`, with seat choice in a lobby view and a start control for the creator.
- [ ] Reconnect on close with backoff and show the connection status. The next view after reconnect replaces the held one.
- [ ] Render online play with the same view functions as hot-seat. Panels for other seats show counts. Controls appear only when the view holds attempts for the viewer.
- [ ] Add the online-room journey to the verify-settle skill, driven against `alchemy dev` with one preview tab per seat.
- [ ] Update `docs/roadmap.md` and `AGENTS.md` to record milestone 6 and the planned removal of hot-seat.

**You see.**

- [ ] Opening an invite link in a second browser shows the lobby with the first player's seat taken.
- [ ] After a build in one browser, the road appears in the others without a reload, and each browser shows only its own hand.

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] `online.story.test.ts` gains cases that a pushed view replaces the model's view, an older view is dropped, a `Rejected` reply surfaces a message without changing the view, and a submit carries the attempt captured from the displayed view. Run `vpr @settle/web#test`.
- [ ] The hot-seat Story and Scene suites still pass. Run `vpr test`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes at the PR head, per the boot recipe. Independent workers on the `swarm workers` role in `pstack-models.md` run the four lanes the swarm rule names. The owner runs the rest. Online lanes use one preview tab per seat against `alchemy dev`.

- [ ] Lane 1. Regression lane against trunk. Run the hot-seat normal-turns journey at trunk and head. Save `hot-seat-trunk.png` and `hot-seat-head.png`. Pass when both reach seat B awaiting roll. Trunk has no online play, so the online lanes gate the behavior the diff adds.
- [ ] Lane 2. Create a room, join from two more tabs by the invite link, and start. Save `lobby.png`. Pass when all three tabs show initial placement with seat A to act.
- [ ] Lane 3. Complete three-seat setup across the tabs. Save `online-setup.png`. Pass when each placement appears in the other tabs and only the acting tab shows placement targets.
- [ ] Lane 4. Play two turns with a build. Save `online-turn-a.png`, `online-turn-b.png`, and `online-turn-c.png`. Pass when each tab shows its own hand in full, counts for the others, and the same board.
- [ ] Lane 5. Read each tab's DOM and received frames after a production roll. Save `privacy.json`. Pass when no tab's DOM or frames contain another seat's per-resource hand.
- [ ] Lane 6. Resolve a seven with a discard, robber move, and theft across tabs. Save `online-seven.png`. Pass when only the discarding tab shows the discard editor and the thief's tab alone gains a visible card.
- [ ] Lane 7. Propose, counter, and accept a trade between two tabs. Save `online-trade.png`. Pass when the third tab sees the offer and cannot act on it, and both hands change by the terms.
- [ ] Lane 8. Reload one tab mid-turn. Save `online-reload.png`. Pass when it returns to the same seat, board, and hand without a new join.
- [ ] Lane 9. Idle all tabs 40 seconds, then act. Save `online-idle.png`. Pass when the action applies in every tab with no reconnect notice.
- [ ] Lane 10. Four-seat room at a narrow viewport. Save `online-mobile.png`. Pass when the lobby, the hand, and the turn controls are reachable without horizontal page scroll.
- [ ] After the swarm, the owner drives one full three-seat online game to victory and attaches the transcript and recording, per the full-game acceptance map.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. Trunk and head both produce hot-seat time from the end-turn click to the next seat's controls rendering. Head also produces the diff-added work, which is the time from a build click in one tab to the road rendering in that tab and in another tab.
- [ ] Probe. A preview script that timestamps the click and the DOM change with `preview_evaluate`. Interleave trunk and head for the hot-seat metric, six runs each, and discard the first.
- [ ] Baseline. The owner records the trunk hot-seat median and spread first.
- [ ] Rule. Hot-seat head is at most trunk plus 10 percent. Online own-tab median is at most 150 ms and other-tab median is at most 200 ms on the local worker. The online numbers are budgets set before measurement.

**Review gate.**

- [ ] The operator reviews screenshots and a video of lanes 2, 4, 6, and 8 in chat before merge.
- [ ] The operator confirms the lobby and invite flow reads correctly to a new player.

**Merge.**

- [ ] The operator squash merges with `gh pr merge <pr-id> --squash`.

## Close the program

- [ ] Confirm all three PRs are merged.
- [ ] Run `vp check --deny-warnings` and `vpr test` against trunk.
- [ ] Run the online-room journey once against trunk on the local worker.
- [ ] Post the close report with the audit trail. List what stays open: a real Cloudflare deploy, turn timers, disconnect policy, and hot-seat removal.

## Appendix A. Prototype evidence

All runs used `alchemy@2.0.0-beta.87`, `effect@4.1.4`, and workerd `2026-10-26` under `alchemy dev` with `Alchemy.localState()`. The prototypes are throwaway and live outside the repository, so there is no branch or SHA. Evidence is the probe output recorded in the design thread.

- **Effect RPC cannot push without an open stream.** `effect/src/rpc/RpcMessage.ts` defines server messages only as replies and stream chunks tied to a request.
- **Open streams do not survive hibernation.** `alchemy/src/Workers/Workerd/RpcWebSocket.ts` closes any restored socket whose attachment has `pending: true` with code 1012. `RpcDurableObject` also owns `fetch` and all socket handlers, so there is no hook for a cookie check at upgrade.
- **One worker with a standard class works.** A Foldkit site with `env: { ROOMS: Cloudflare.DurableObject("GameRoom") }` and a `cloudflare:workers` class delivered per-seat frames and survived a 40 second idle. The instance id changed and both sockets stayed open.
- **One worker with the Effect-native class fails.** Exporting a `Cloudflare.DurableObject<Self>()` class from the Vite-built entry failed at load with `No match for module: node:process`.
- **Two workers with the Effect-native class work.** A Foldkit site bound to an Effect-native `Backend` worker hosting an Effect-native `GameRoom` passed the same probe. The upgrade crossed the service binding, Schema attachments survived the wake, and a socket claiming seat `Z` was refused with a `SchemaError`.
- **The Foldkit Vite plugin works under Vite+ with one alias.** Run in this repository. `@foldkit/vite-plugin@0.29.0` in `apps/web/vite.config.ts` builds with `vp build`. Installing it alone made pnpm add `vite@8.3.8` for the plugin's peer, and `packages/game-model` tests then failed with `Cannot read properties of undefined (reading 'config')`. Adding `"vite": "npm:@voidzero-dev/vite-plus-core@1.5.1"` to the web app's dev dependencies removed the second Vite. On a clean install with the plugin, the alias, `effect@4.1.4`, and Alchemy, `vpr test` passed 215 tests and `vp check --deny-warnings` passed.
- **Alchemy drives the real web app in dev.** `alchemy dev` with `Cloudflare.Website.Foldkit("Web", { rootDir: "apps/web" })` served the Settle page and compiled `/src/entry.ts`, both with status 200. No browser rendered the page in that run.

## Appendix B. Alternatives considered

- **`RpcDurableObject` with a `Watch` stream.** Rejected. Every wake from hibernation would drop subscribed sockets, and seat identity could not be bound at upgrade.
- **Forking Alchemy's RPC socket transport** to add an auth hook and a push frame. Rejected. It means owning a fork of beta internals.
- **One worker with a standard Durable Object class.** Works, but the operator wants Effect-native code where possible.
- **View returned in the submit response.** Rejected in favor of one push path for all seats. A second delivery path would need its own privacy proof.
- **Server projection outside the engine.** Rejected. What a seat may see is a game rule, and the engine is where it can be tested without a network.
- **Event log or delta sync.** Rejected for this milestone. A full view is a few kilobytes, and full views make reconnect trivial.

## Appendix C. Risks and open questions

- **The production build through Alchemy is unproven.** `alchemy dev` drives the Vite+ dev server. The build that `alchemy deploy` runs has not been exercised, because deploys are out of scope. The first deploy may surface a Vite+ incompatibility.
- **Stale `node_modules` after a dependency change.** A leftover second Vite in `node_modules` breaks the test runner even when the lockfile is clean. Owners reinstall from scratch after any manifest change.
- **Alchemy is a beta.** Versions are pinned exactly. An upgrade is its own PR.
- **The Effect bump** from 4.1.2 to 4.1.4 touches every package. The toolchain commit passed the full check and test suite on a clean install.
- **Hibernation and the service binding are proven only on local workerd.** A real deploy is out of scope and needs the operator's go.
- **Socket lanes have no screenshot.** M6-2's live lanes save JSON transcripts. The root reads the transcripts, not a summary of them.
- **Attachment size.** A socket attachment must stay under 16,384 bytes. It holds only the seat.
- **Seat cookies are bearer secrets.** Anyone with the cookie holds the seat. Accounts come in a later milestone.
- **`Secure` cookies on local HTTP.** Browsers treat `localhost` as secure, but the owner confirms the cookie is stored in the preview browser and records the result.
