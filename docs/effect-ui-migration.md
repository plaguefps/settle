# Effect UI migration

The web client moved from Foldkit 0.x to Effect UI, which is in public preview and has no upgrade guide yet. This page explains what the migration changed, where Effect UI removed code, and what is still open. The pinned snapshot is `@effect/ui@87a704b` from pkg.pr.new, and its peer is `effect ^4.1.4`.

## Where Effect UI simplifies the client most

These three places gain the most from Effect UI. They are ranked by how much code goes away, largest first.

1. **Drafts and panel state.** `developmentChoice`, `tradeDraft`, `selectedMaritime`, `discardDraft`, `selectedAttempt`, `buildKind`, `isTopologyVisible` and `renderError` live in the root `OnlineModel`. `receive` in `online.ts` clears them by hand, and the `tradeContext` and `developmentContext` guards check them on each edit. As child components keyed by their turn token, each draft becomes the child's own Model. The runtime then drops a stale draft when the key changes. The discard draft would keep its key while another seat discards, so no code is needed to keep it. `animationRequests` stays in the root, because `receive` builds it by comparing consecutive views.
2. **Request state that the runtime already tracks.** The lobby buttons read `model.request.kind` for "Creating room…" and "Joining…". `h.isRunning(CreateRoom)` and `h.isRunning(ClaimSeat)` can replace those reads. `Component.provide` scopes the HTTP and clipboard Layers to the Commands that use them. `RoomRequest` stays, because `probing` and `claiming` route the claim's reply differently, and a background probe must not show "Joining…".
3. **The clock countdown.** The old root ticked every 250 milliseconds, so the whole page re-rendered to redraw a few lines of text. The migration did this one. `ClockPanel` in `clock-view.ts` owns `{ now, anchor }`. Its tick Subscription is listed only while a clock runs. The parent keys it by the view version and the clocks, so a new view mounts it with a fresh anchor. This deleted `connections/countdown.ts`, `Message.TickedClock`, `OnlineModel.countdown`, `isCounting`, both anchor resets in `receive`, and the subscription merge in `application.ts`.

## What the migration changed

- **Root.** `OnlineDef` in `online.ts` is the `Html.component` definition, and `application.ts` finishes it as `AppNoDeps` and `App`. `updateOnline` is `OnlineDef.update` with one handler per message. Each handler returns the Model unchanged, or a step built with `$.evolve` and `.run`, and the shared pieces such as `connect`, `wait`, `send` and `receive` take a step and return one. `test/fold.ts` runs a sequence of messages through `AppNoDeps.update`, which every component exposes and which returns the next Model with the Commands it issued, for tests that check those Commands. The fake room in `test/online-room.ts` answers a tab from Scene and Story steps, because a Scene does not expose the Model. It reads the pending `SendFrame`, settles it, and delivers the room's frames through the socket Subscription.
- **Commands.** HTTP, clipboard, and socket sends are `Command.Service` definitions (`rooms/CreateRoom`, `rooms/ClaimSeat`, `rooms/SendFrame`, `rooms/CopyInvite`). Their Layers come from `onlineCommands`. Timers and DOM work are `Command.make`. `FocusOnline` still focuses by selector. Effect UI's own `HtmlCommand.focus` needs a ref, and the views would need refs threaded through them first.
- **Room socket.** Effect UI has no managed resources. `roomSubscription` lists one Subscription keyed by socket URL and epoch. The Subscription opens the socket, emits `OpenedSocket`, streams the frames, and emits one `ClosedSocket` when the socket ends. A new key closes the old socket before the next one opens. The open channel is held by the `RoomSocket` service for `SendFrame`. `framesFrom`, its acquire wait, and `ReleasedSocket` are gone.
- **Routing.** The Foldkit app took over link clicks only to load the page again. Links are now plain anchors, and the entry reads the room code from `window.location`. `RequestedUrl`, `ChangedUrl`, `CompletedNavigation`, and `LoadUrl` are gone. The `head` option sets the document title.
- **Views.** A TypeScript AST codemod rewrote about 110 `h.tag([attributes], [children])` calls into builder chains. The codemod logged three attributes that it could not map, and they were fixed by hand. The topology control is now a native checkbox. `<option>` values use `.attr("value", …)`, because `.value` applies only to `input`, `textarea`, and `select`.
- **Board.** `BoardElement` is bound with `Html.customElement`. The element itself, `board-element.ts`, did not change.
- **Lint.** `effecttsgo/experimental-api-usage` and `effecttsgo/unstable-api-usage` are off for `apps/web/**`. Every Effect UI export is marked experimental, and the client's HTTP, socket and clipboard modules are marked unstable in effect 4.1.4.
- **DevTools.** `DevToolsVite.plugin` in `apps/web/vite.config.ts` mounts the inspector overlay and runs its MCP server in development. `@effect/ui-devtools` and `@effect/ui-kit` are pinned to the same snapshot as `@effect/ui`, so move all three together. Its hot reload is off because it would restore the Model, and its join epoch, across a full reload.
- **Infra.** `infra/alchemy.run.ts` builds the site with `Cloudflare.Website.Vite` in place of `Cloudflare.Website.Foldkit`, which needs the Foldkit Vite plugin's build manifest.

## What is still open

- The three places above are done only for the countdown.
- No production deploy was tried. The first deploy stays deferred to Release polish.
- The snapshot moves with Effect UI's `main`. Pin a newer commit on purpose, and run the browser journeys after the change.
