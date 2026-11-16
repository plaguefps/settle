# Online room

Drive a private online room from one preview tab per seat against the local worker. The room owns the game. Each tab shows only its own seat's hand, development cards, and legal controls, with counts for every other seat.

## Launch the stack

Only one stack fits on a host at a time: the Backend binds fixed port 1337 and the site binds 5199, and `vpr test` boots its own stack too. Check first, then launch from the checkout root on a clean install:

```sh
ss -ltnp | grep -E ':(1337|5199)\b' && echo "busy: stop the other stack first"
setsid vpr dev:online > "$RUN/dev.log" 2>&1 & echo $! > "$RUN/dev.pid"
grep -m1 'Done:' "$RUN/dev.log"   # wait for: Done: 2 succeeded
```

Every resource must log `(local)`: `[Backend] created (local)` and `[Web] created (local)`. Never run `alchemy deploy`. Stop the stack with `kill -- -$(cat "$RUN/dev.pid")` and confirm both ports are free. The Alchemy sidecar that serves both ports runs in its own session, so a port can stay busy after that. Then read the listener's PID from `ss -ltnp`, confirm its command runs from your checkout and its process group is not your shell's, and stop that group.

## One cookie jar per seat

A seat is an HttpOnly, `Secure`, `SameSite=Strict` cookie scoped to `/api/rooms/<code>`. One browser holds one seat per room, so every seat needs its own cookie jar. Preview tabs in one profile share a jar, but cookies are per host, and Chromium resolves every `*.localhost` name to loopback and treats it as a secure context. Give each seat its own host on the same stack:

| Seat | Origin |
| ---- | ------ |
| A (host) | `http://localhost:5199` |
| B | `http://b.localhost:5199` |
| C | `http://c.localhost:5199` |
| D | `http://d.localhost:5199` |

Open each with `preview_open({url, reuseExistingTab:false, open:false})` and keep its `tabId`. Cookies on these origins are stored and sent on the socket upgrade although the page is plain `http`, because `localhost` names are secure contexts. `document.cookie` stays empty because the cookie is HttpOnly.

## Journey

1. Seat A opens `http://localhost:5199/` and clicks `#create-room`. The URL becomes `/r/<code>`, the lobby shows `You are seat A, the host.` and seats B to D `open`.
2. Read the code from the URL. Seats B and C open `http://<seat>.localhost:5199/r/<code>`. Each sees `Not seated in this room.` and `#join-room`. Click it once; the button reads `Joining…` and stays disabled until the reply. The room assigns the lowest free seat.
3. In the lobby, seat A sees `Remove` (`#remove-seat-<X>`, named `Remove seat X`) beside every other taken seat. Removing one closes that seat's tabs with `Removed from the room.` and `The host removed you from the room.`, with only `Start a new room` (`#new-room`, a link to `/`): no `Join again`, no `Reconnect now`, no retry. Inside a room, the header's `New room` link also leads to `/`. Every other tab's lobby shows the seat open, and the next joiner takes it. A removed player rejoins only by opening the invite link again, which shows the normal join screen. Remove after Start is refused.
4. Seat A's `#start-game` reads `Start game with 3 seats` once A to C are taken. Click it. Every tab shows `Initial placement`; only the placing seat's `#placement-target` holds options, others read `Waiting for seat X`.
5. Place by choosing an option in `#placement-target` with `preview_act` `select`, then clicking the placement button. Each placement appears in the other tabs without reload, and the log reads `Seat X placed a ...`.
6. After setup, the acting tab shows `#roll`, its own five resource counts, and `N cards in hand` for the others. Turn controls, trades, discards, robber moves, and development cards appear only in the tab whose seat may act ([normal turns](normal-turns.md), [negotiation](negotiation.md), [development](development.md)).

## Proof points

- Privacy: in every tab, `document.querySelectorAll('.seat-summary dl').length === 1`, and that panel is the tab's own seat. The other panels show `.hand-count`. Received frames are not reachable from the page; read the room's frames with `apps/server/test/probe.mjs` when a transcript is needed.
- Status: `#online-status` always shows the connection (`Connected.`, `Connection lost. Retrying (attempt n).`, `Room unavailable.`, `Disconnected: ...`) and the latest notice. `Reconnect now` appears whenever the tab is not connected. `Join again` appears when the room no longer knows the seat or after three failed connects in a row, and stays with `Reconnect now` if that claim fails. After three connects in a row fail before opening in a started game, the tab sends one claim to ask the room why (a browser cannot read the upgrade's status). A lobby tab never sends that claim, since there it would take a fresh seat; it keeps retrying and offers `Join again`. A refusal stops retrying with its message and one control: `Join again` with `Reconnect now` for `ambiguous-seat`, `Start a new room` for `no-room`, `started`, or `seat-taken`, `Reload the room` for other refusals, and `Room unavailable.` with `Reconnect now` for `room-unavailable`. If the claim returns the tab's own seat, three more failed connects stop at `Disconnected: the room refuses this browser's connection.` with `Reconnect now` and `Join again`. If the claim returns a different seat (only possible in the lobby, when this browser's cookie is gone), the tab takes that seat and the notice says so until a later notice replaces it. If the claim cannot reach the server, retrying continues. A view for another seat stops the tab with only `Reload the room`. A rejected action appears in the turn status as `The room rejected that action: <reason>.`, or in the lobby under the banner, and the view stays as it was. An action that lost a race to another seat's reads `Another action reached the room first, so yours was not applied.`, with `Your draft is kept; check it and send it again.` while a draft is still open. A rejection moves focus to the current decision or the status. An action with no reply for 10 seconds reconnects and is not resent.
- Reload: reloading a tab mid-game returns the same seat, board, and hand with no join step. Its log restarts with `Rejoined the room as seat X.` and lists no earlier placements; the next placement adds exactly one line.
- Idle: after 40 seconds idle, an action still applies in every tab, with no reconnect notice.

Record each step as passed, failed, or skipped. Close every tab you opened and stop the stack.
