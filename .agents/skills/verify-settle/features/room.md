# Room

Drive a private room from one preview tab per seat against the local worker. The room owns the game. Each tab shows only its own seat's hand, development cards, and legal controls, with counts for every other seat. A seat the host gave to a bot needs no tab.

## Launch the stack

Each checkout can run its own stack beside the others. A stack prefers port 5199 for the site and 1337 for the Backend, and takes the next free ones when they are busy. Never assume a port: another checkout's game may answer on it. Launch from the checkout root on a clean install, and read the site's address from your own log:

```sh
setsid vpr dev > "$RUN/dev.log" 2>&1 & echo $! > "$RUN/dev.pid"
grep -m1 'Done:' "$RUN/dev.log"   # wait for: Done: 2 succeeded
grep -o "url: '[^']*'" "$RUN/dev.log"   # your site's origin
```

Every decision runs on a room clock (180 s placement turn, 10 s roll, 60 s turn plus 15 s per action up to 90 s, 10 s robber, victim, free road and offer, 15 s discard window). A manual journey that pauses longer than a clock sees the room act for the seat. Start the stack with `SETTLE_CLOCK_SCALE=<factor>` in its environment to scale every clock: `10` for slow manual play, `0.5` for the solo journey, `0.2` for the clocks and absent journeys, `2` for the pause and join journeys, `0.01` for the delete journey. The scale also applies to the hour an empty room stays open. At `0.01` that is 36 seconds, and every other empty room in your checkout's local storage goes with it, so do not run it beside rooms you want to keep. The scale also applies to the bots' half-second pause. The worker logs `GameRoom instance started` with the `clockScale` it read. Only the worker's environment sets it; no request can.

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

1. Seat A opens `http://localhost:5199/` and clicks `#create-room`. The URL becomes `/r/<code>`, the lobby shows `You are seat A, the host.` and seats B to D `open`.
2. Read the code from the URL. Seats B and C open `http://<seat>.localhost:5199/r/<code>`. Each sees `Not seated in this room.` and `#join-room`. Click it once; the button reads `Joining…` and stays disabled until the reply. The room assigns the lowest open seat.
3. In the lobby, seat A sees `Remove` (`#remove-seat-<X>`, named `Remove seat X`) beside every other taken seat. Removing one closes that seat's tabs with `Removed from the room.` and `The host removed you from the room.`, with only `Start a new room` (`#new-room`, a link to `/`): no `Join again`, no `Reconnect now`, no retry. Inside a room, the header's `New room` link also leads to `/`. Every other tab's lobby shows the seat open, and the next joiner takes it. A removed player rejoins only by opening the invite link again, which shows the normal join screen. After Start, only a player who took a bot's seat can be removed ([joining over a bot](#joining-over-a-bot)).
4. Seat A's `#start-game` reads `Start game with 3 seats` once A to C are taken. Click it. Every tab shows `Initial placement`; only the placing seat's `#placement-target` holds options, others read `Waiting for seat X`.
5. Place by choosing an option in `#placement-target` with `preview_act` `select`, then clicking the placement button. Each placement appears in the other tabs without reload, and the log reads `Seat X placed a ...`.
6. After setup, the acting tab shows `#roll`, its own five resource counts, and `N cards in hand` for the others. Each tab always lists its own development hand. Turn controls, trades, discards, robber moves, and development card plays appear only in the tab whose seat may act, and only that tab can buy a card ([normal turns](normal-turns.md), [negotiation](negotiation.md), [development](development.md)).

## Proof points

- Privacy: in every tab, `document.querySelectorAll('[data-slot=seat-summary] dl').length === 1`, and that panel is the tab's own seat. The other panels show `[data-slot=hand-count]`. Received frames are not reachable from the page; read the room's frames with `apps/server/test/probe.mjs` when a transcript is needed.
- Status: `#status-banner` always shows the connection (`Connected.`, `Connection lost. Retrying (attempt n).`, `Room unavailable.`, `Disconnected: ...`) and the latest notice. `Reconnect now` appears whenever the tab is not connected. `Join again` appears when the room no longer knows the seat or after three failed connects in a row, and stays with `Reconnect now` if that claim fails. After three connects in a row fail before opening in a started game, the tab sends one claim to ask the room why (a browser cannot read the upgrade's status). That claim asks only for a seat the browser already holds, so it never takes a bot's seat. A lobby tab does not send it; it keeps retrying and offers `Join again`. A refusal stops retrying with its message and one control: `Join again` with `Reconnect now` for `ambiguous-seat`, `Start a new room` for `no-room`, `started`, or `seat-taken`, `Reload the room` for other refusals, and `Room unavailable.` with `Reconnect now` for `room-unavailable`. If the claim returns the tab's own seat, three more failed connects stop at `Disconnected: the room refuses this browser's connection.` with `Reconnect now` and `Join again`. If the claim returns a different seat (another tab of this browser joined again and got it), the tab takes that seat and the notice says so until a later notice replaces it. If this browser holds no seat any more, because the host removed it, the tab reads `This browser no longer holds a seat in this room. Reload the room to join again.` with `Reload the room`. If the claim cannot reach the server, retrying continues. A view for another seat stops the tab with only `Reload the room`. A rejected action appears in the turn status as `The room rejected that action: <reason>.`, or in the lobby under the banner, and the view stays as it was. An action with no reply for 10 seconds reconnects and is not resent.
- Reload: reloading a tab mid-game returns the same seat, board, and hand with no join step. Its log restarts with `Rejoined the room as seat X.` and lists no earlier placements; the next placement adds exactly one line.
- Idle: after 40 seconds idle, an action still applies in every tab, with no reconnect notice.

## Clocks

`#clock-status` under the connection banner lists the public clocks as plain text, the decision on screen first: `Seat A to roll: 7 s left.`, `Seats B and C to discard: 3 s left.`, `Seat A to finish the turn: 52 s left, paused.` while a sub-decision pauses the turn, and `Seat B ran out of time; the room is playing its placement.` while the bot plays one out. Every tab shows the same clocks. The lobby and a won game show none.

Proof with one idle tab (scale 0.2): the idle seat's first placement turn runs out, its pieces appear, it goes absent (its tab shows `Disconnected for inactivity.`) and the bot places its second turn at once; it presses `Join again` and every log reads `Seat B joined again.`; its roll runs out and every log reads `Seat B's clock ran out; the room played roll for it.`; its turn runs out, the log ends that turn with `The bot played end-turn for absent seat B.`, and its tab shows `Disconnected for inactivity.`; an offer to it before its turn reads `The offer from seat A to seat B expired: ...` with no cards moved; and a discard window nobody answers ends with `Seat X discarded N cards.` for every owing seat. `apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=clocks` drives exactly this.

## Bots

In the lobby, only the host's tab shows `Add a bot` (`#add-bot`), and only while a seat is free. Each click seats a bot in the lowest free seat: the row reads `Seat B: bot` in every tab, and every log reads `A bot took seat B.`. The bot's row has the same `Remove` (`#remove-seat-B`) as a player's, and the log then reads `The bot left seat B.`. One player and two bots enable `#start-game`. A join with every seat taken replaces the lowest bot. Only a room full of players refuses it.

In the game, a bot's panel heading ends with `(bot)`. `#clock-status` reads `Seat B to roll: the bot is playing.` with no time left and never says a bot is away. Its moves come about half a second apart, and their log lines read like a player's, without `The bot played`. An offer to it is answered after the same half second: it logs `The bot in seat B declined the offer from seat A: ...` or `Seat B accepted seat A to seat B: ...`. A bot near its next build makes offers on its own turn, at most one to each seat. One made to this tab shows `Seat B offers you 1 brick for your 1 wool.` in a highlighted box at the top of the turn panel, takes focus, and runs the 10 second trade clock. An absent seat's bot declines every offer and makes none. A discard window that a player also owes keeps its countdown for that player.

`apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=solo` proves this from one tab through to a winner. It fails on a page error, a second tab, a closed room socket, any move marked as made by the room for a player, a bot that never built, or a game in which no bot made an offer, declined one, or accepted one.

## Joining over a bot

Open the invite link in a fresh cookie jar, in a full lobby with a bot or in a running game, and click `#join-room`. The tab gets the lowest bot seat that is not on turn, with its hand and pieces. Its log opens with `You play seat B in place of a bot.`, and every other log adds exactly one line, `A player took over seat B from its bot.`. The panel's `(bot)` mark goes, and the seat's decisions show a countdown. If the only bot is on turn, `#join-room` stays at `Joining…`, the banner reads `The only bot is taking its turn. You join when it ends.`, and the tab joins within about a second of the turn's end. A finished game or a table of players refuses the join.

In the game, only the host's tab shows `Remove` (`#remove-seat-<X>`, named `Remove seat X`), on the panel of each seat a player took from a bot. Clicking it closes that player's tabs as in the lobby. Every other log adds `The bot took seat B back.`, the `(bot)` mark returns, and the bot plays on from what the seat owes, even in the middle of its turn. The removed browser can join again by the link.

`apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=join` (scale 2) drives this and saves a screenshot of each step. The wait for the only bot and the full lobby are covered by `tests/e2e/join.play.test.ts` and `lobby.play.test.ts`.

## Absent seats

The moves in this section need at least one other player's tab connected. With none, the game pauses ([nobody connected](#nobody-connected)).

A seat whose placement or turn clock runs out is absent. Its tabs close with `Disconnected for inactivity.`, the notice `You were disconnected for inactivity: ...`, and only `Join again` (`#rejoin-room`): no `Reconnect now`, and the tab opens no socket on its own. Every other tab's `#clock-status` shows `Seat B is away: its turn ran out of time. A bot plays it until it joins again.`, its log shows `Seat B ran out of time and is away. ...`, and the bot's moves read `The bot played <kind> for absent seat B.` (`#clock-status` reads `Seat B to roll: the bot is playing.` and so on). No clock runs for an absent seat: its roll, turn, robber, victim, free roads, and discards go about half a second after they arrive, and an offer to it reads `The bot declined for absent seat B the offer from seat A: ...` half a second after it is sent. A discard window a present seat also owes keeps its countdown for that seat. Only placement and turn clocks make a seat absent.

`Join again`, or opening the invite link, takes the seat back at once (those sockets carry `?join=1`, and so does each retry of one that has not opened; a reconnect after an open socket drops does not, so a tab whose network dropped while it went absent lands on `Disconnected for inactivity.` when the network returns, and no other tab logs it joining until `Join again`): the tab shows `Connected.`, other tabs log `Seat B joined again.` and drop the away line, and the seat's next decision runs its normal countdown. `apps/web/test/verify-rooms.mjs` with `ROOM_JOURNEY=absent` (scale 0.2) drives this with a declined offer and a timed bot roll.

## Nobody connected

When the last player's tab closes, drops, or is disconnected for inactivity, the game pauses: no clock runs out and no bot moves. Bot seats and absent seats do not count as connected. Opening the invite link again in the same browser shows the same view, with the time each clock had left when the tab closed. A solo player disconnected for inactivity sees a notice ending `While another player is connected, a bot plays your seat; otherwise the game waits for you. Join again to take it back.`, and `Join again` continues the game on a fresh clock.

After an hour with nobody connected the room is deleted, in any phase. The worker logs `GameRoom deleted: nobody was connected`. Opening the link then shows `Not seated in this room.`, and joining shows `This room does not exist. Check the invite link.` with `Start a new room`. `apps/web/test/verify-rooms.mjs` drives this with `ROOM_JOURNEY=pause` (scale 2) and `ROOM_JOURNEY=delete` (scale 0.01).

Record each step as passed, failed, or skipped. Close every tab you opened and stop the stack.
