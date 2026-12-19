---
name: verify-settle
description: Drive Settle's private rooms from placement through victory, plus focused board and topology journeys, with real input and verification evidence.
---

# Verify Settle

Verify complete room games or focused journeys. `/` is the create-room page and `/r/<code>` is a room's invite link. A room seats three or four, each a player with their own browser and cookie jar or a bot the host added, on the local worker. After setup, each tab shows five resource counts only for its own seat and `N cards in hand` for every other seat. Seven resolves through simultaneous discards by every owing seat, in any order, then a different hex, explicit victim choice, and one resource draw by the room.

## Launch

From the checkout root, use Node matching `package.json` engines and the Vite+ `vp` CLI. Run `vp install --frozen-lockfile` on a cold checkout. Read [the feature index](features/README.md) and choose the requested journey.

Choose an unused evidence directory outside the checkout. For this run use `RUN=/tmp/settle-control-skill-evidence` only if absent, otherwise choose a unique suffix.

Room journeys need the Backend worker. Launch the local stack as [the room map](features/room.md) describes, and open one tab per seat there.

The instance helper launches the web dev server alone, without the Backend. Use it for the create-room page doctor and the renderer fixtures `/test/board.html` and `/test/pieces.html`. It cannot create a room.

```sh
.agents/skills/verify-settle/scripts/instance.py launch "$RUN"
cat "$RUN/server.log"
```

The Linux helper launches the repo's web dev command on a free loopback port with `--strictPort`. It records the command, PID identity, cwd, port, tested HEAD, and dirty state in `instance.json`. Wait for Vite's ready message. A collision is a launch failure. Clean up this run and retry in a new directory. Do not reuse another server.

Discover live tool schemas through `ALL_TOOLS` for `preview_status`, `preview_open`, `preview_snapshot`, `preview_act`, `preview_evaluate`, `preview_recording_start`, `preview_recording_stop`, and `t3_preview_close`. Call `preview_status` first. Open your own tab with `preview_open({target:{kind:"environment-port",port:PORT},reuseExistingTab:false})`. Retain its returned `tabId` for every call. Never drive another tab.

## Doctor

```sh
.agents/skills/verify-settle/scripts/instance.py doctor "$RUN" > "$RUN/doctor.json.txt"
```

This read-only check verifies process identity and cwd, owning process group of the listening socket, unchanged git HEAD, dirty state and tracked/untracked file contents, Node and Vite+ versions, and that `/` serves the Settle app shell. Run it again whenever the instance looks wrong. Source edits after launch require a fresh launch record.

Finish doctor with `preview_snapshot({tabId,save:true})` at `/`. Require title `Settle · Game room`, heading `Game room`, the status `No room yet.`, and an enabled `#create-room` button reading `Create a room`. No board and no gallery render on this page. Read-only `preview_evaluate` may inspect `document.title` and DOM text. HTTP success alone does not pass doctor. Record browser errors as failures. On the stack, the same page at `http://localhost:5199/` is the room journey's entry.

## Drive

Use [initial placement](features/initial-placement.md), [topology](features/topology.md), [normal turns](features/normal-turns.md), [bank and port exchanges](features/maritime.md), [player negotiation](features/negotiation.md), [development cards](features/development.md), [full-game acceptance](features/full-game.md), or [room](features/room.md). Use the full-game map for an uninterrupted setup-to-ten journey with a complete transcript, recording, and public resource ledger. Each map lists its entry points and proof. Mark each attempted path passed, failed, or skipped. A skipped path does not pass because another worked.

Use `preview_act` for input. Examples are `{action:"select",selector:"#placement-target",values:["v:-5:-1"],tabId}`, `{action:"press",key:"Tab",tabId}`, and `{action:"click",locator:"aria-ref=REF",tabId}`. Get refs from the latest snapshot. A new snapshot, navigation, or handoff invalidates old refs. Prefer current refs or stable selectors to coordinates. If a snapshot returns no accessibility tree, use stable selectors confirmed through read-only DOM inspection. Native canvas markers need the read-only geometry recipe in the placement map. Do not call imaginary `preview_click` tools.

Acceptance requires native browser input through the public app. Do not mutate model or engine state, custom-element projections, dispatch events, or call test-only endpoints. Read-only diagnostics are allowed. A proven app defect gets a precise repro and evidence, not an expanded implementation scope.

## Evidence

Start `preview_recording_start({tabId})` before actions. Keep a transcript with feature/path, seat tab, input, before/after status, target label, supplies, and resource counts. Record exact HEAD, ports, command, runtime versions, browser doctor, failures, and skips in `$RUN/report.md`. Save snapshots at launch, first second-settlement grant, and completion using `preview_snapshot({tabId,save:true})`. Copy returned PNG paths and snapshot text into `$RUN`.

Stop with `preview_recording_stop({tabId})` and copy its returned local video path into `$RUN`. Capture actions and intermediate outcomes as well as the final screen. Evidence belongs outside the checkout and survives cleanup.

`apps/web/test/verify-rooms.mjs` drives rooms on `vpr dev` with one Playwright context per seat. `ROOM_JOURNEY=setup` (the default) covers four-seat keyboard and three-seat mouse and touch placement, own-tab grants, sevens, topology, and the 360px layout. `ROOM_JOURNEY=game` plays three seats to a win. `ROOM_JOURNEY=solo` opens one context, adds two bots, removes one and adds it back, then plays the game to a winner in that one tab, answering the bots' offers and making its own until a bot has declined one and accepted one ([bots](features/room.md#bots)); start the stack with `SETTLE_CLOCK_SCALE=0.5` to halve the bots' pauses. `ROOM_JOURNEY=join` opens a second context in a running game of one player and two bots: the friend takes a bot's seat by the invite link, plays a turn, is removed by the host, sees the bot play on, and returns by the link ([joining over a bot](features/room.md#joining-over-a-bot)); start the stack with `SETTLE_CLOCK_SCALE=2`. `ROOM_JOURNEY=parity` proves keyboard focus through a seven with discards and a Year of Plenty choose, cancel and play, and captures every tab's log after a bank exchange, a purchase, a played card, and a declined, a cancelled and an accepted offer. `ROOM_JOURNEY=clocks` needs the stack started with `SETTLE_CLOCK_SCALE=0.2`: seat B never acts, and the room places, rolls, and plays its turn; an offer to B expires; and seats that never discard have the discard window run out ([clocks](features/room.md#clocks)). `ROOM_JOURNEY=pause` needs `SETTLE_CLOCK_SCALE=2`: the only player closes the tab during a bot's turn and on their own clock, and finds the same view each time. `ROOM_JOURNEY=delete` needs `SETTLE_CLOCK_SCALE=0.01`, which makes the hour 36 seconds: an empty lobby is deleted, and one with its host connected is kept ([nobody connected](features/room.md#nobody-connected)). Run the other journeys with production clocks or a generous scale such as `SETTLE_CLOCK_SCALE=10`, so a slow step is not overtaken by a clock. It requires `BOARD_TEST_ORIGIN`, the `url` that your stack printed, and reads `ROOM_EVIDENCE`, `PLAYWRIGHT_MODULE`, and `CHROMIUM_PATH`. `apps/web/test/verify.mjs` proves the renderer fixtures and textures on the helper's dev server, not public UI acceptance. Supply `BOARD_TEST_ORIGIN` for your port. Resolve Playwright from the environment or an external test-tools install through `PLAYWRIGHT_MODULE`; use `CHROMIUM_PATH` if needed. Do not add a runtime dependency. Label synthetic boundary checks separately. They are not normal UI play or proof that a user can cause those failures.

## Cleanup

Stop recording and copy evidence before closing your tab with `t3_preview_close({tabId})`. Then run:

```sh
.agents/skills/verify-settle/scripts/instance.py cleanup "$RUN"
ls -l "$RUN"
```

The helper verifies PID start identity, cwd and process group before signaling its group, then checks the port is closed. It refuses stale or reused PIDs. Never kill by process name. If the owner already exited, inspect its log and port and record that fact without signaling a stale PID. Confirm screenshots, video, transcript, and `cleanup.txt` remain. Clean up failed runs too. Stop a room stack as [the room map](features/room.md) describes.

## Helpers

`scripts/instance.py` supplies only launch, process doctor, and cleanup for the web dev server. It needs Linux `/proc`, Python 3, git, Node and `vp` on PATH. All three invocations appear above. Browser tools remain the driver. A host without these tools can use the existing external Playwright verifiers, but must report the missing preview proof.

Maintain the map when controls change. `/maintain-verification-skill`, when available, supports that audit. This skill grants no external publishing or messaging authority.
