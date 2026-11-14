# Project context

Settle is a Vite+ workspace monorepo for browser-based base Catan. The rewrite supports local initial placement and normal turns for three or four seats. The engine implements all development-card effects, Largest Army, hidden-point scoring, and immediate own-turn victory. Browser startup shuffles the deck once; buy/play controls and deliberate active-seat hand reveal are available. Local seven resolution supports ordered discards, live robber movement, explicit victim choice, and weighted theft. A `GameRoom` Durable Object runs private online rooms on the local worker, and the web client plays them from separate browsers at `/online` and `/r/<code>`. Local hot-seat at `/` stays as a regression harness until online play covers its journeys, then it is removed. [The roadmap](docs/roadmap.md) records milestone progress.

## Package responsibilities

| Path                   | Responsibility                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`             | Foldkit application state and UI, PixiJS board rendering, browser adapters, the room connection, and future audio.                     |
| `apps/server`          | Effect-native `Backend` worker and `GameRoom` Durable Object: seat cookies, room state, server randomness, and per-seat socket views.  |
| `packages/game-model`  | Shared board IDs, schemas, integer topology, and deterministic board generation.                                                       |
| `packages/game-engine` | Headless rules and projections. Owns Setup and Game snapshots, validation, legal targets, production, purchases, and turn transitions. |
| `packages/protocol`    | Schema-backed HTTP and WebSocket contracts. `ServerMessage` can carry only per-seat views, never `Game` or `Setup`.                    |
| `packages/bots`        | Scaffold for bot planning and heuristics.                                                                                              |
| `packages/tsconfig`    | Shared TypeScript configuration used by all source workspaces.                                                                         |

`infra/` owns infrastructure and deployment composition. `infra/alchemy.run.ts` composes the Foldkit `Web` site, whose entry `apps/web/src/worker.ts` forwards `/api/*` to the `Backend` worker over a service binding. Run it locally with `vpr dev:online` (`alchemy dev --no-input`). Never run `alchemy deploy` without the operator's go.

Applications compose internal packages. Internal packages do not depend on applications. The dependency direction is:

```text
web         -> game-model, game-engine, protocol
server      -> game-model, protocol, game-engine, bots
protocol    -> game-model, game-engine
bots        -> game-model, game-engine
game-engine -> game-model
```

Internal packages export TypeScript source. Package tests live beside their code. `tests/e2e` is reserved for cross-application scenarios, `infra` for deployment composition, and `public` for shared game assets served by Vite.

## State and rendering

- The engine owns game rules. Local setup runs the engine synchronously in the browser. Future network play assigns authoritative room state, deadlines, and randomness to the server and exposes viewer projections to clients.
- A schema-backed `Session` is either placing with `Setup` or playing with `Game`. The final setup road atomically calls `startGame` and replaces the session. No live Setup remains beside Game. Game starts deck-pending; the app stores it before ShuffleDeck and accepts only its matching result. Initialized progress owns the remaining ordered deck and seats own ready/new/played collections. UI hands, bank, supplies, and legal targets come from `projectSetup` or `projectFor`. Online rooms send only `projectPlacement` and `projectFor` views, each for its own seat; `projectDraw` is local-only.
- DOM and Pixi deliver distinct setup/build envelopes containing full captured attempts. Roll and end-turn buttons capture engine TurnAttempts. Deck commands use Effect Random.shuffle on the engine standard deck. Deck failure consumes identity; retry captures a fresh revision. Dice commands draw two independent d6 through installed Effect Random and preserve RollRequest identity on success or failure.
- New board reserves a generation immediately and stores a pending request with generation and seed. Inputs are disabled and targets empty until its matching result. Restart and seat-count changes invalidate pending board, deck, dice, theft, and discard draft tokens. Renderer errors persist across reset until reconnect.
- The app owns a bounded ten-entry log. The engine owns rules and accounting. Seven decisions suppress ordinary actions until resolution. Discard queue membership is frozen at seven; token.seat is the actor and progress.turn.seat is the roller. Theft stores its canonical request before DrawTheft. Failed draws consume identity; retries lock the victim and use a fresh revision.
- Placement attempts retain the generation, step, seat, and target captured from the displayed state. Restarts advance generation. Do not replace captured context with newer state when delivering an attempt.
- Game.progress owns one persistent TurnFrame and a bounded Activity while running, or the winner and retained frame when finished. The frame owns the active seat, before-roll or real after-roll timing, and actionCardUsed. GameView.phase is derived UI status only.
- The engine owns the sole committed trade offer inside ready.offer. Trade responses use action-specific participant permissions; ordinary actor rights stay with the active seat. TradeDraft strings retain captured context. Only acceptance transfers cards.
- The app Model is hot-seat `Model` or `OnlineModel`, chosen by route at startup; switching modes reloads the page. Online holds the room code, connection, and the latest `View` for its seat. It never holds a `Game` or `Setup` and never runs engine rules. Both modes render through one `Screen` (`session-view.ts`); online derives it from the held view, so only the viewer's own hand and attempts appear.
- `connections/room.ts` owns the room socket as a Foldkit managed resource per connection epoch and a subscription over its frames, decoded as `ServerMessage` at the boundary. Update drops any view not newer by version, generation, and revision. Online submits send the attempt captured from the displayed view, one at a time; the room's `Accepted` and the sender's `View` may arrive in either order. Claims are sent one at a time; the room assigns the lowest free seat, and refuses a request whose cookies match two seats. In the lobby the host may remove another taken seat: the room deletes its credential, closes its sockets with code 4001, and sends views or takes actions only from sockets whose accepted credential is still the seat's. A removed tab stops without reconnecting or claiming. The seat cookie is HttpOnly and the client never reads it. A sent action that gets no reply in 10 seconds drops the socket and reconnects; nothing is resent. The client never shows a view for a seat other than its own, and backoff resets only after a socket has stayed open.
- Foldkit owns application state and effects. A typed custom element sends complete projections to a scoped Effect renderer. Pixi objects stay in the browser adapter.
- The model owns board topology. Rendering projects its integer lattice without creating another adjacency graph. The board and gallery share SVG artwork definitions.
- Renderer projections may coalesce. Retained pieces and presentation requests must tolerate skipped intermediate updates. Animation acknowledgements never advance game rules.

The [board documentation](docs/board-rendering.md) defines geometry, renderer lifetime, presentation requests, and browser verification. The [setup engine reference](packages/game-engine/README.md) describes its public API.

## Toolchain and checks

Use `vp` for dependency management, workspace tasks, builds, linting, formatting, type checks, and tests. Vite+ delegates package management to the pnpm version pinned in `package.json`. The same manifest owns the supported Node range. Workspace overrides supply Vite and Vitest through Vite+.

`vpr <task>` is the shorthand for `vp run <task>`. Use `vpr test` for the repository test task, which includes lint regressions and workspace tests. `vp test` invokes the test runner directly.

| Command                           | Purpose                                                  |
| --------------------------------- | -------------------------------------------------------- |
| `vp install --frozen-lockfile`    | Install pinned dependencies and run the toolchain patch. |
| `vpr dev`                         | Start the web development server.                        |
| `vp check --deny-warnings`        | Check formatting, lint rules, and types.                 |
| `vpr test`                        | Run lint regressions and workspace tests.                |
| `vpr build`                       | Build the web application.                               |
| `vp check --no-fmt --no-lint`     | Run type checks without formatting or lint rules.        |
| `vp lint --fix --deny-warnings .` | Apply automatic lint fixes.                              |
| `vp fmt --write .`                | Format the repository.                                   |

The root `prepare` script patches Vite+'s bundled Oxlint and oxlint-tsgolint with `@effect/tsgo`. Keep their versions compatible. Root `vite.config.ts` owns lint and formatting configuration. The vendored anti-slop plugins enforce synchronous Schema codec and Option absence rules. [Plugin provenance](tools/oxlint/anti-slop/UPSTREAM.md) records their constraints.

## Framework and browser verification

Use the project [Foldkit skill](.agents/skills/foldkit/SKILL.md) for application work. Installed Foldkit 0.170.0 declarations take precedence over newer skill examples. Check the installed version before applying API guidance.

Use the [verify-settle control skill](.agents/skills/verify-settle/SKILL.md) to launch an isolated instance, drive public UI journeys, capture evidence, and clean up owned processes. Browser proof supplements Story, Scene, and engine tests.

`apps/web/test/verify-setup.mjs` exercises the public setup interface. `apps/web/test/verify.mjs` covers textures, native input, and renderer fixtures. Both accept `BOARD_TEST_ORIGIN`, `PLAYWRIGHT_MODULE`, and `CHROMIUM_PATH`. The setup runner also accepts `SETUP_EVIDENCE`. These test entries do not belong in the production build.

Roll acceptance reserves N+8 revisions. Builds reserve two and end turn one. Seven activity floors preserve successful completion capacity. Further theft retries need three increments; exhausted failures project restart-required. Hands and occupancy remain canonical; bank and supplies are derived.

DevelopmentHandUI stores a captured turn token, local editor identity, and optional projected play. Accepted transitions conceal it. Free roads have their own BoardAttempt envelope containing FreeRoadAttempt. Resource choices select engine-projected attempts without reconstructing rules.
