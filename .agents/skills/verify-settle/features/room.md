# Room

Drive a private room from one preview tab per seat against the local worker. The room owns the game. Each tab shows only its own seat's hand, development cards, and legal controls, with counts for every other seat. A seat the host gave to a bot needs no tab.

## Launch the stack

Each checkout can run its own stack beside the others. A stack prefers port 5199 for the site and 1337 for the Backend, and takes the next free ones when they are busy. Never assume a port: another checkout's game may answer on it. Launch from the checkout root on a clean install, and read the site's address from your own log:

```sh
setsid vpr dev > "$RUN/dev.log" 2>&1 & echo $! > "$RUN/dev.pid"
grep -m1 'Done:' "$RUN/dev.log"   # wait for: Done: 2 succeeded
grep -o "url: '[^']*'" "$RUN/dev.log"   # your site's origin
```

Every decision runs on a room clock (180 s placement turn, 10 s roll, turn on the host's timer, 60 s unless changed, plus 15 s per action up to 30 s above it, 10 s robber, victim and free road, 15 s offer and discard window). A manual journey that pauses longer than a clock sees the room act for the seat. Start the stack with `SETTLE_CLOCK_SCALE=<factor>` in its environment to scale every clock: `10` for slow manual play, `0.5` for the solo journey, `0.2` for the clocks and absent journeys, `2` for the pause journey, `0.01` for the delete journey. The scale also applies to the hour an empty room stays open. At `0.01` that is 36 seconds, and every other empty room in your checkout's local storage goes with it, so do not run it beside rooms you want to keep. The scale also applies to the bots' pauses (0.75 s to roll or end a turn, to answer an offer, 1.5 s for most moves, 5.75 s to confirm its own offer). The worker logs `GameRoom instance started` with the `clockScale` it read. Only the worker's environment sets it; no request can.

Every resource must log `(local)`: `[Backend] created (local)` and `[Web] created (local)`. Never run `alchemy deploy`. Stop the stack with `kill -- -$(cat "$RUN/dev.pid")` and confirm that the ports your log names are free. The Alchemy sidecar that serves both ports runs in its own session, so a port can stay busy after that. Then read the listener's PID from `ss -ltnp`, confirm its command runs from your checkout and its process group is not your shell's, and stop that group.

## One cookie jar per seat

A seat is an HttpOnly, `Secure`, `SameSite=Strict` cookie scoped to `/api/rooms/<code>`. One browser holds one seat per room, so every seat needs its own cookie jar. Preview tabs in one profile share a jar, but cookies are per host, and Chromium resolves every `*.localhost` name to loopback and treats it as a secure context. Give each seat its own host on the same stack. This guide writes `5199`; use your own port:

| Seat | Origin |
| ---- | ------ |
| A (host) | `http://localhost:5199` |
| B | `http://b.localhost:5199` |
| C | `http://c.localhost:5199` |
| D | `http://d.localhost:5199` |

Open each with `preview_open({url, reuseExistingTab:false, open:false})` and keep its `tabId`. Cookies on these origins are stored and sent on the socket upgrade although the page is plain `http`, because `localhost` names are secure contexts. `document.cookie` stays empty because the cookie is HttpOnly.

## Journey

The room deals the four colors to its seats at random when it is created. These maps write `Red`, `Blue`, `Orange` and `White` for seats A to D; read the real ones from the lobby.

1. Seat A opens `http://localhost:5199/` and clicks `#create-room`. The URL becomes `/r/<code>`, the lobby shows four chairs in a row and no board: your own, in the color it was dealt with `host` under it (its text also says `You are`, for screen readers), and three empty ones. Below them are the rules: the sliders `#points-to-win`, `#turn-timer` and `#card-limit`, the switches `#friendly-robber` and `#hide-bank-cards`, and `#usual-rules`, which puts the usual values back. Only the host can change them; every other tab shows the same values as they change.
2. Read the code from the URL. Seats B and C open `http://<seat>.localhost:5199/r/<code>`. Each sees `Not seated in this room.` and `#join-room`. Click it once; the button reads `Joining…` and stays disabled until the reply. The room assigns the lowest free seat.
3. In the lobby, seat A sees × (`#remove-seat-<X>`, named `Remove Blue`) beside every other taken seat. A guest's own chair is a button (`#rename-open`) that opens a slip with `#rename` and `#rename-save`; the new name keeps its number, shows in every tab, and cannot change once the game starts. Removing a player closes that seat's tabs with `Removed from the room.` and `The host removed you from the room.`, with only `Start a new room` (`#new-room`, a link to `/`): no `Join again`, no `Reconnect now`, no retry. Inside a room, the corner's `Leave Room` link also leads to `/`. Every other tab's lobby shows the chair empty, and the next joiner takes it. A removed player rejoins only by opening the invite link again, which shows the normal join screen. Remove after Start is refused.
4. Seat A's `#start-game` reads `Start game with 3 players` once A to C are taken. Click it. Every tab shows the board; only the placing seat's tab marks places, others read `Red is placing a settlement`.
5. Place by clicking a marked place ([initial placement](initial-placement.md)). Each piece appears in the other tabs without reload, and their logs read `Blue placed a ...`.
6. After setup, the acting tab shows `#roll`. Every tab shows its own resources and development cards below the board, and the others' counts at their places. Turn controls, trades, discards, robber moves, and development card plays appear only in the tab whose seat may act ([normal turns](normal-turns.md), [trades](trading.md), [development](development.md)).
7. Once a seat has won, only seat A's final score has `#play-again`; the others read `#next-game`, that the host can start another game. Seat A clicks it. Every tab of the room goes to the lobby of one new room, at the same new `/r/<code>`, with the names and the host's rules of the last game. Bots do not come along, and the seats after the host's go by who arrives first. A tab that was closed comes along when it opens the finished game's link again. If a tab cannot follow, its final score says why in `#next-problem`, and `#play-again` reads `Join the new room`. `#go-home` on the final score takes any player to `/`, and the next game does not take that tab along.

## Proof points

- Privacy: in every tab, there is one `[data-slot=hand]`, and the place named `You` is the tab's own. The other places hold counts only. Received frames are not reachable from the page; read the room's frames with `apps/server/test/probe.mjs` when a transcript is needed.
- Status: `#status-banner` is always in the page. During a game it is out of sight, for screen readers only, while the tab is connected and has nothing to say. Otherwise it shows the connection (`Connected.`, `Connection lost. Retrying (attempt n).`, `Room unavailable.`, `Disconnected: ...`) and the latest notice. `Reconnect now` appears whenever the tab is not connected. `Join again` appears when the room no longer knows the seat or after three failed connects in a row, and stays with `Reconnect now` if that claim fails. After three connects in a row fail before opening in a started game, the tab sends one claim to ask the room why (a browser cannot read the upgrade's status). A lobby tab never sends that claim, since there it would take a fresh seat; it keeps retrying and offers `Join again`. A refusal stops retrying with its message and one control: `Join again` with `Reconnect now` for `ambiguous-seat`, `Start a new room` for `no-room`, `started`, or `seat-taken`, `Reload the room` for other refusals, and `Room unavailable.` with `Reconnect now` for `room-unavailable`. If the claim returns the tab's own seat, three more failed connects stop at `Disconnected: the room refuses this browser's connection.` with `Reconnect now` and `Join again`. If the claim returns a different seat (only possible in the lobby, when this browser's cookie is gone), the tab takes that seat and the notice says so until a later notice replaces it. If the claim cannot reach the server, retrying continues. A view for another seat stops the tab with only `Reload the room`. A rejected action appears under the turn status (`#turn-error`) in plain words, such as `That place is already taken.`, or in the lobby under the banner, and the view stays as it was. An action with no reply for 10 seconds reconnects and is not resent.
- Reload: reloading a tab mid-game returns the same seat, board, and hand with no join step. Its log restarts with `You rejoined the game` and lists nothing earlier; the next move adds its own lines. If the first socket after the load fails, the tab asks the room at once whether this browser holds a seat, with a claim that never takes one. A seated tab then reconnects by itself, and only a tab the room says holds no seat shows `#join-room`. While the room cannot be reached, the tab keeps retrying and asking.
- Idle: after 40 seconds idle, an action still applies in every tab, with no reconnect notice.

## Sound

The corner of the lobby and of the table has a tile for each of the room's own controls: `#game-log-open` (during a game), `#sound-open` and `#leave-room`. A pointer that rests on one, or the keyboard on it, shows its name (`[data-slot=corner-tip]`: `Game Log`, `Sound 80%`, `Leave Room`), except while what it opens is open. `#sound-open` is a loudspeaker with a bar as long as the volume, which its text also says to a screen reader (`[data-slot=volume]`: `80%`, or `Off` while muted). It opens a slip with the slider `#volume`, in steps of 10, and the switch `#mute`. A new browser starts at 80%. The browser keeps both in `localStorage` under `settle:sound`, and one that was muted before that key existed (`settle:muted`) stays muted.

Anywhere in a room, ArrowUp and ArrowDown change the volume by one step, also where the page scrolls (Page Up, Page Down, Space, Home and End still scroll it). They leave it alone on a focused slider, which they move, while the Game Log is open, which they scroll, and with Shift, Ctrl, Alt or Meta held. ArrowUp ends a mute at the volume from before. Once a change stands, one card tick plays at the new volume, and `#volume-status` says it to a screen reader, except while the slip is open, where the slider does. The page that starts a room has no corner and no such keys. `apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=setup` drives the keys, the mute and a reload in the lobby.

## Interface size

`#scale-open` in the corner opens the slip that sets how large the whole page is drawn: `#scale-auto` (the default) and a radio for each step the window has room for, `#scale-0.9` to `#scale-2.5`. A step needs a window of 1400 by 620 times itself, the least in which nothing on the table touches; 0.9 needs 1341 in width alone. A window with room for one step or none (1341 to 1399 wide, or 1340 and less, where the smaller layouts keep the usual size) has no tile. `auto` takes the largest step whose 1536 by 740 fits and that leaves the board no smaller: 0.9 at 1366x768, 1 at 1440x790 and 1920x1080, 1.5 at 2560x1300, 2.5 at 3840x2030. The step drawn is `--scale` on `<html>`; the choice is in `localStorage` under `settle:scale`, and stands while a smaller window draws a smaller step. `ROOM_JOURNEY=setup` fills a four-seat table with the most it can hold and fails if anything touches in the least window of any step (`size-*.png`), so change the limits in `apps/web/src/display/settings.ts` when it does. Popups and flying cards are placed in window pixels, so check at a scale above 1 that each popup lies beside its tile and that cards land on the hand. After a resize the dice glide for 0.6 s; wait for them before a screenshot.

## Clocks

`#clock-status` beside the dice is the time left for what the status says. It is a shrinking wedge, with the seconds in figures once few are left; its text always reads such as `7s`. While a discard or robber clock runs it shows that one, and the paused turn clock is not shown. During an offer the turn clock runs on, and it shows whichever of the two ends first. Every tab shows the same time. It is empty while a bot decides, and after the game.

Proof with one idle tab (scale 0.2): the idle seat's first placement turn runs out, its pieces appear, it goes absent (its tab shows `Disconnected for inactivity.`) and the bot places its second turn at once; it presses `Join again` and the logs read `Blue came back`; its roll runs out and they read `Blue rolled 8 (ran out of time)`; its turn runs out, they read `Blue ran out of time`, and its tab stays `Connected.`; an offer to it before its turn ends with `The offer ran out of time` and no cards moved; and a discard window nobody answers ends with `Orange discarded N cards (ran out of time)` for every owing seat. `apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=clocks` drives exactly this.

## Bots

In the lobby, only the host's tab shows `Seat a bot` (`#add-bot`), on the next empty chair. Each click seats a bot in the lowest free seat: its place (`#seat-B`) reads `Blue bot` in every tab. The bot's place has the same × (`#remove-seat-B`) as a player's. One player and two bots enable `#start-game`. A join with every seat taken is refused with the same message as any full room until the host removes a bot.

In the game, a bot's place is tagged `Bot`. `#clock-status` is empty while it decides. It rolls and ends its turn after 0.75 s, and takes 1.5 s over its other moves. It acts on the answers to its own offer 5.75 s after making it, and their log lines read like a player's, without `(played by a bot)`. An offer to it is answered after 0.75 s with `Blue accepted the offer` or `Blue declined`. A bot near its next build makes offers on its own turn, at most one to each seat. One made to this tab shows on a mat over the hand, takes focus, and runs the 15 second trade clock ([trades](trading.md#players)). An absent seat's bot declines every offer and makes none. A discard window that a player also owes keeps its countdown for that player.

`apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=solo` proves this from one tab through to a winner. It fails on a page error, a second tab, a closed room socket, any move marked as made by the room for a player, a bot that never built, or a game in which no bot made an offer, declined one, or accepted one.

## Absent seats

The moves in this section need at least one other player's tab connected. With none, the game pauses ([nobody connected](#nobody-connected)).

A seat whose player does nothing for a whole placement turn, or for two of their turns in a row once play has begun, is absent when that clock runs out; any action, on any seat's turn, starts the count again. Its tabs close with `Disconnected for inactivity.`, the notice `You were disconnected for inactivity. ...`, and only `Join again` (`#rejoin-room`): no `Reconnect now`, and the tab opens no socket on its own. Every other tab tags its place `Away` and logs `Blue became inactive; a bot plays for now`, and the bot's moves read like `Blue rolled 8 (played by a bot)`. No clock runs for an absent seat: its roll, turn, robber, victim, free roads, and discards go after the bot's usual pauses, and an offer to it reads `Blue declined (played by a bot)` three quarters of a second after it is sent. A discard window a present seat also owes keeps its countdown for that seat. Only a placement or turn clock running out makes an idle seat absent.

`Join again`, or opening the invite link, takes the seat back at once (those sockets carry `?join=1`, and so does each retry of one that has not opened; a reconnect after an open socket drops does not, so a tab whose network dropped while it went absent lands on `Disconnected for inactivity.` when the network returns, and no other tab logs it joining until `Join again`): the tab shows `Connected.`, other tabs log `Blue came back` and drop the tag, and the seat's next decision runs its normal countdown. `apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=absent` (scale 0.2) drives this with a declined offer and a timed bot roll.

## Nobody connected

When the last player's tab closes, drops, or is disconnected for inactivity, the game pauses: no clock runs out and no bot moves. Bot seats and absent seats do not count as connected. Opening the invite link again in the same browser shows the same view, with the time each clock had left when the tab closed. A solo player disconnected for inactivity sees a notice ending `While another player is connected, a bot plays your seat; otherwise the game waits for you. Join again to take it back.`, and `Join again` continues the game on a fresh clock.

After an hour with nobody connected the room is deleted, in any phase. The worker logs `GameRoom deleted: nobody was connected`. Opening the link then shows `Not seated in this room.`, and joining shows `This room does not exist. Check the invite link.` with `Start a new room`. `apps/web/test/verify-rooms.mjs` drives this with `ROOM_JOURNEY=pause` (scale 2) and `ROOM_JOURNEY=delete` (scale 0.01).

Record each step as passed, failed, or skipped. Close every tab you opened and stop the stack.
