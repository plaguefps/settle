# Project context

Settle is a Vite+ workspace monorepo for browser-based base Catan for three or four seats. The engine implements initial placement, normal turns, seven resolution, trading, all development-card effects, both awards, hidden-point scoring, and immediate own-turn victory. A `GameRoom` Durable Object runs private rooms on the local worker, and the web client plays them from separate browsers: `/` creates a room and `/r/<code>` is its invite link. There is no local game mode. The browser never runs engine rules. [The roadmap](docs/roadmap.md) records milestone progress.

## Package responsibilities

| Path                   | Responsibility                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`             | Effect UI application state and UI, PixiJS board rendering, browser adapters, the room connection, and future audio.                   |
| `apps/server`          | Effect-native `Backend` worker and `GameRoom` Durable Object: seat cookies, room state, server randomness, and per-seat socket views.  |
| `packages/game-model`  | Shared board IDs, schemas, integer topology, and deterministic board generation.                                                       |
| `packages/game-engine` | Headless rules and projections. Owns Setup and Game snapshots, validation, legal targets, production, purchases, and turn transitions. |
| `packages/protocol`    | Schema-backed HTTP and WebSocket contracts. `ServerMessage` can carry only per-seat views, never `Game` or `Setup`.                    |
| `packages/bots`        | Heuristic bot decisions from one seat's own view. The room calls it when a clock runs out and for absent seats; see its README.        |
| `packages/tsconfig`    | Shared TypeScript configuration used by all source workspaces.                                                                         |
| `tests/e2e`            | Plays of several real client tabs against the real room, in-process. Nothing depends on it.                                            |

`infra/` owns infrastructure and deployment composition. `infra/alchemy.run.ts` composes the Vite `Web` site, whose entry `apps/web/src/worker.ts` forwards `/api/*` to the `Backend` worker over a service binding. Run it locally with `vpr dev` (`alchemy dev --no-input`), which serves port 5199, or the next free port when another checkout holds it, and prints the `url`. Never run `alchemy deploy` without the operator's go.

Applications compose internal packages. Internal packages do not depend on applications. The dependency direction is:

```text
web         -> game-model, game-engine, protocol
server      -> game-model, protocol, game-engine, bots
protocol    -> game-model, game-engine
bots        -> game-model, game-engine
game-engine -> game-model
tests/e2e   -> web, server, game-engine, protocol
```

`apps/web/src` keeps its entry modules (`entry.ts`, `worker.ts`) and `style.css` at the top. `style.css` only loads Tailwind v4 and declares the theme and the `narrow` variant. Everything else is in four directories:

| Directory     | Contents                                                                                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app`         | The root component, its Model, messages, update and refs, and `screen.ts`, the projections that components render.                                          |
| `components`  | Everything that renders DOM: Effect UI components and stateless view functions. A file is named for what it renders, with no `-view` suffix.                |
| `canvas`      | The board's custom element, Pixi renderer, textures and SVG artwork, and the projection schemas they take. Its source imports nothing from the other three. |
| `connections` | The room socket.                                                                                                                                            |

Style elements with Tailwind classes, always passed through `cn` (the `cn` package) or a `cva` variant, since `@shadcn/lint` reads only those calls. `anti-slop-effect/require-cn-class` rejects plain class text in `.class()` or `className`. `components/styles.ts` holds the styles several components share, such as `button`. Values come from the `@theme` tokens in `style.css`: `@shadcn/lint` rejects arbitrary values, raw palette colors and classes Tailwind cannot generate, and its errors name the nearest token. Add a token when none fits. The `--text-*` tokens declare no line height, so text keeps the one it inherits, while Tailwind's own sizes such as `text-sm` also set one. A token named like a color (`--text-control` beside `--color-control`) makes `text-control` a color, so give each token a name no other namespace uses. Classes are never test hooks: tests and journeys use roles, ids and `data-slot`.

Internal packages export TypeScript source. Package tests live beside their code. `tests/e2e` holds cross-application scenarios, `infra` is reserved for deployment composition, and `public` for shared game assets served by Vite.

## State and rendering

- The engine owns game rules. The room runs it on the server and owns authoritative state, randomness, and deadlines. Clients receive viewer projections.
- Every decision a seat owes runs against a room clock (`game-room/clock.ts`: one rules config, stored `RoomClock`, `reconcile`, `dueOf`). After each accepted transition the room rearms its clocks and points the Durable Object's one alarm at the earliest deadline. The alarm, and every incoming message before its own move, runs `catchUp` (`timeouts.ts`): a roll clock submits the projected roll, a trade clock cancels the offer, a placement or turn clock starts a bot playout paced one move per `pace` through the alarm, and other sub-decisions go to the `Bot` service, which receives only `viewFor` the seat it plays. Room moves are marked `auto` in the last action. A placement or turn clock running out also marks the seat absent (stored `absent`): `sendView` closes an absent seat's sockets with code 4002, `handle` refuses its moves, no clock runs for it, and the bot plays its main decision as a playout and its discards and offer replies through the `standIn` time, each one `pace` after it arrives. A socket upgrade with the seat's cookie and the protocol's join marker (`joinQuery`) runs `rejoin` through `admit`, which ends the absence and starts that seat's decision on a fresh clock; an unmarked upgrade leaves the seat absent, so `sendView` closes it with 4002. Time comes from Effect's `Clock`, so tests use `TestClock`. `SETTLE_CLOCK_SCALE`, read only from the worker's environment, scales every clock for local journeys.
- A room is a lobby, placing with `Setup`, or playing with `Game`. The final setup road atomically calls `startGame`. No live Setup remains beside Game. Game starts deck-pending; the room resolves each pending draw that `projectDraw` reports (deck shuffle, dice, theft) from server randomness. Initialized progress owns the remaining ordered deck and seats own ready/new/played collections. Rooms send only `projectPlacement` and `projectFor` views, each for its own seat. UI hands, bank, supplies, and legal targets come from that view.
- DOM and Pixi deliver distinct setup/build envelopes containing full captured attempts. Roll and end-turn buttons capture engine TurnAttempts from the displayed view.
- The app owns a bounded ten-entry log, built from consecutive views and the room's last accepted action. The engine owns rules and accounting. Seven decisions suppress ordinary actions until resolution. A seven opens one discard window whose owing seats are frozen at the roll. Every owing seat discards once, in any order, with a token carrying the window's opening revision, so another seat's discard never stales it; token.seat is the discarding seat and progress.turn.seat is the roller. The engine keeps failed-draw retries (`retry-deck`, `retry-theft`), which consume identity and use a fresh revision. A room resolves draws itself, so they do not occur there.
- Placement attempts retain the generation, step, seat, and target captured from the displayed state. Do not replace captured context with newer state when delivering an attempt.
- Game.progress owns one persistent TurnFrame and a bounded Activity while running, or the winner and retained frame when finished. The frame owns the active seat, before-roll or real after-roll timing, and actionCardUsed. GameView.phase is derived UI status only.
- The engine owns the sole committed trade offer inside ready.offer. Trade responses use action-specific participant permissions; ordinary actor rights stay with the active seat. The trade draft's typed counts keep the context they were opened on. Only acceptance transfers cards.
- The app Model is `AppModel`. It holds the room code, connection, and the latest `View` for its seat. It never holds a `Game` or `Setup` and never runs engine rules. It renders through one `Screen` (`app/screen.ts`) derived from the held view, so only the viewer's own hand and attempts appear. `app/message.ts` owns the message union and the card-count parser. The four drafts are headless components: `DiscardDraft`, `TradeDraft`, `CardChoice` and `MaritimeChoice`. Each owns what the player has entered and reports a finished attempt, which the root submits as `AttemptedTurn`. The root draws their elements, so its refs reach them.
- `connections/room.ts` owns the room socket as one Effect UI Subscription keyed by socket URL and connection epoch, decoded as `ServerMessage` at the boundary. The `RoomSocket` service holds the open channel for the `SendFrame` Command. Update drops any view not newer by version, generation, and revision. Submits send the attempt captured from the displayed view, one at a time; the room's `Accepted` and the sender's `View` may arrive in either order. Claims are sent one at a time; the room assigns the lowest free seat, and refuses a request whose cookies match two seats. In the lobby the host may remove another taken seat: the room deletes its credential, closes its sockets with code 4001, and sends views or takes actions only from sockets whose accepted credential is still the seat's. A removed tab stops without reconnecting or claiming, and so does a tab closed for inactivity (code 4002), whose Join again opens a fresh socket with the cookie it holds. The model's `joining` state puts the join marker on the first socket after a page load and on Join again, and on each retry of either until a marked socket opens. A reconnect after an open never carries it. `View` frames list the absent seats. The seat cookie is HttpOnly and the client never reads it. A sent action that gets no reply in 10 seconds drops the socket and reconnects; nothing is resent. The client never shows a view for a seat other than its own, and backoff resets only after a socket has stayed open. A playing view also carries the seat and kind of the last accepted action and whether the room made it on a clock's expiry, the same for every seat and never its contents; every `View` frame carries the room's public clocks with the time left at sending, which the `ClockPanel` child component counts down from local ticks while a clock runs; the log uses it only when the view is exactly one version newer than the held one. A view the room pushes moves focus only when it hands this seat a decision its held view did not, and never while this tab's own action awaits its answer. A trade draft, card choice or exchange counts only while the view it was made on is shown (`viewName`), so any newer view drops it. A discard draft is keyed by its discard token, so it lasts while views still offer that token.
- Effect UI owns application state and effects. The root component is `AppDef` in `app/root.ts`, finished in `app/application.ts`. Its update, `updateApp`, has one handler per message, and each returns the next Model or an Effect UI step that runs Commands. A typed custom element, bound with `Html.customElement`, sends complete projections to a scoped Effect renderer. Pixi objects stay in the browser adapter.
- The model owns board topology. Rendering projects its integer lattice without creating another adjacency graph. Board textures come from the shared SVG artwork definitions.
- Renderer projections may coalesce. Retained pieces and presentation requests must tolerate skipped intermediate updates. Animation acknowledgements never advance game rules.

The [board documentation](docs/board-rendering.md) defines geometry, renderer lifetime, presentation requests, and browser verification. The [setup engine reference](packages/game-engine/README.md) describes its public API.

## Toolchain and checks

Use `vp` for dependency management, workspace tasks, builds, linting, formatting, type checks, and tests. Vite+ delegates package management to the pnpm version pinned in `package.json`. The same manifest owns the supported Node range. Workspace overrides supply Vite and Vitest through Vite+.

`vpr <task>` is the shorthand for `vp run <task>`. Use `vpr test` for the repository test task, which includes lint regressions and workspace tests. `vp test` invokes the test runner directly.

| Command                           | Purpose                                                  |
| --------------------------------- | -------------------------------------------------------- |
| `vp install --frozen-lockfile`    | Install pinned dependencies and run the toolchain patch. |
| `vpr dev`                         | Start the site and the room worker locally, to play.     |
| `vpr dev:web`                     | Start the web development server alone, without rooms.   |
| `vp check --deny-warnings`        | Check formatting, lint rules, and types.                 |
| `vpr test`                        | Run lint regressions and workspace tests.                |
| `vpr build`                       | Build the web application.                               |
| `vp check --no-fmt --no-lint`     | Run type checks without formatting or lint rules.        |
| `vp lint --fix --deny-warnings .` | Apply automatic lint fixes.                              |
| `vp fmt --write .`                | Format the repository.                                   |

The root `prepare` script patches Vite+'s bundled Oxlint and tsrs with `@effect/tsgo`. Each `@effect/tsgo` release supports only the versions its README lists, so `vite-plus` can be no newer than the installed `@effect/tsgo` allows. `@oxlint/plugins` matches the bundled Oxlint. GitHub runs `vp check --deny-warnings`, `vpr test` and `vpr build` on every pull request (`.github/workflows/ci.yml`); nothing deploys from CI. Root `vite.config.ts` owns lint and formatting configuration. The vendored anti-slop plugins enforce synchronous Schema codec and Option absence rules. [Plugin provenance](tools/oxlint/anti-slop/UPSTREAM.md) records their constraints.

## Framework and browser verification

The client runs on Effect UI, the experimental `effect/ui` modules of the pinned `effect` package. Its own docs ship in the package: the `effect/ui` section of `apps/web/node_modules/effect/AGENTS.md` and `ai-docs/src/90_ui/`. They and the installed source take precedence over any other copy. The [migration notes](docs/effect-ui-migration.md) record what changed from Foldkit 0.x.

While `vpr dev` or `vpr dev:web` runs, the Effect UI DevTools overlay sits in a corner of each page, and agents can read the open page's messages, Commands and Model through the `effect-ui` MCP server in `.mcp.json`. Each dev server picks a free DevTools port, and `tools/devtools/mcp.mjs` connects to the newest dev server running in its own checkout, so checkouts never see each other's pages. It also connects while none runs, and its tools appear once one does. Start with `list_sessions`: each tab load is one session. `dispatch` is on and runs the real update and Commands, so it can make moves in the room. Use it to inspect and reproduce; acceptance still needs real input. A change to the app reloads the page and restores the Model, but interrupts in-flight Commands: a tab that was waiting to reconnect, or for the room's answer, keeps waiting until Reconnect now or a manual reload. The console names the interrupted Commands. Builds include none of this.

Plays (`apps/web/src/app/*.play.test.ts`) mount the real app and run its Commands and Subscriptions over scripted sockets, HTTP replies and a test clock, so broken wiring between them fails `vpr test`. `apps/web/test/room-play.ts` holds the scripted room and runs each scenario under five render flushes. Assert what the player or the room observes: text, controls, frames, URLs and close codes. Pixi, real focus and cookies stay with the browser runners.

`tests/e2e/*.play.test.ts` mount several real tabs, each with its own cookie jar, against the real site worker, Backend routes and `GameRoom` handlers in one process on one `TestClock`, so a client and a room that drift apart in protocol, clocks, absence or rejoin fail `vpr test` in seconds. `apps/server/test/in-process.ts` runs the handlers over a fake native Durable Object state and takes one room event at a time; `tests/e2e/table.ts` holds the browsers, the network and the steps. `passes` wakes the room at each alarm it set. Seats come only from create and claim requests. They do not prove hibernation, real alarms, workerd's sockets, input gates or RPC, or a browser's own cookies: those stay with `room.integ.test.ts` and the browser journeys.

Use the [verify-settle control skill](.agents/skills/verify-settle/SKILL.md) to launch an isolated instance, drive public UI journeys, capture evidence, and clean up owned processes. Browser proof supplements Story, Scene, and engine tests.

`apps/web/test/verify-rooms.mjs` drives rooms on `vpr dev` with one browser context per seat; its journeys are `setup`, `parity`, `game`, `clocks`, and `absent` (the last two need the stack started with `SETTLE_CLOCK_SCALE=0.2`; run the others with production clocks or a generous scale). `apps/web/test/verify.mjs` covers textures, native input, and renderer fixtures. Both accept `BOARD_TEST_ORIGIN`, `PLAYWRIGHT_MODULE`, and `CHROMIUM_PATH`. The rooms runner requires `BOARD_TEST_ORIGIN`, the `url` that this checkout's `vpr dev` printed. The rooms runner also accepts `ROOM_JOURNEY` and `ROOM_EVIDENCE`. These test entries do not belong in the production build.

Roll acceptance reserves N+8 revisions. Builds reserve two and end turn one. Seven activity floors preserve successful completion capacity. Further theft retries need three increments; exhausted failures project restart-required. Hands and occupancy remain canonical; bank and supplies are derived.

A seat's own development hand is always listed in its tab. `CardChoice` holds only a pending Year of Plenty or Monopoly play attempt, which carries its own turn token. Free roads have their own BoardAttempt envelope containing FreeRoadAttempt. Resource choices select engine-projected attempts without reconstructing rules.
