# Settle

Settle's rewrite uses pnpm workspaces and Vite+. The web index supports native initial placement on a deterministic CATAN base board and retains the terrain and building-piece gallery.

## Workspaces

| Directory              | Package               | Responsibility                                                      |
| ---------------------- | --------------------- | ------------------------------------------------------------------- |
| `apps/web`             | `@settle/web`         | Foldkit UI, PixiJS board rendering, browser connections, and audio  |
| `apps/server`          | `@settle/server`      | Cloudflare Worker, authentication, Durable Objects, and persistence |
| `packages/game-model`  | `@settle/game-model`  | Shared IDs, commands, topology, and viewer-state schemas            |
| `packages/protocol`    | `@settle/protocol`    | Versioned HTTP and WebSocket contracts                              |
| `packages/game-engine` | `@settle/game-engine` | Headless game runtime, rules, projections, and snapshots            |
| `packages/bots`        | `@settle/bots`        | Bot planning and heuristics                                         |
| `packages/tsconfig`    | `@settle/tsconfig`    | Shared TypeScript configuration                                     |

## Dependency direction

```text
web         -> game-model, game-engine, protocol
server      -> game-model, protocol, game-engine, bots
protocol    -> game-model
bots        -> game-model, game-engine
game-engine -> game-model
```

Applications compose internal packages. Internal packages do not depend on applications. All application and domain workspaces reference `@settle/tsconfig` as a development dependency.

Local initial placement runs the engine in the browser. Network play will use viewer projections, with the server owning authoritative room state, deadlines, and randomness. Bot commands will follow the same validation path as player commands.

The game engine is game-specific and headless. Turn resolution belongs in `packages/game-engine`; rendering and animation belong in the browser. The engine owns local initial-placement rules and complete setup projections. ECS is deferred until it clearly simplifies the rules.

## Application directories

`apps/web/src` contains `app`, `features`, `canvas`, `connections`, `audio`, and `ui`.

`apps/server/src` contains `auth`, `persistence`, `layers`, and `durable-objects`. Each Durable Object has its own directory: `lobby-registry`, `user-session`, and `game-room`.

`infra` holds deployment composition. `tests/e2e` holds cross-application scenarios; package tests live with their package.

`public` retains the existing game assets. The web app serves these assets through its Vite `publicDir` configuration.

Empty feature directories contain `.gitkeep` files so Git preserves the structure. Scaffold-only workspaces retain an empty module entrypoint so their typecheck runs before application code exists. Internal packages export TypeScript source.

## Tooling commands

Select a Node.js version matching `engines.node` in `package.json` with your runtime manager. Vite+ supports Node.js 22.18.0 or later in the 22.x series, 24.11.0 or later in the 24.x series, or any version from 26.0.0 onward. The repository does not pin an exact Node.js version. Use pnpm 10.34.9 from `packageManager`. With the global Vite+ CLI, `vp install` delegates dependency installation to pnpm. You can also use pnpm directly.

Run these commands from the repository root after `pnpm install`:

| Command             | Purpose                                                  |
| ------------------- | -------------------------------------------------------- |
| `pnpm typecheck`    | Check root tooling and all source workspaces with Vite+  |
| `pnpm lint`         | Lint the monorepo with Oxlint; warnings fail the command |
| `pnpm lint:fix`     | Apply automatic lint fixes                               |
| `pnpm format`       | Format the monorepo with Oxfmt                           |
| `pnpm format:check` | Check formatting without writing files                   |
| `pnpm check`        | Run integrated formatting, linting, and type checks      |

Vite+ runs TypeScript checks through its bundled oxlint-tsgolint. Each source workspace has a `typecheck` script and a `tsconfig.json` extending `@settle/tsconfig`. The browser configuration adds DOM libraries; the base configuration has no ambient runtime types.

The root typecheck covers TypeScript configuration files, infrastructure, scripts, and end-to-end tests. The JSON-only `@settle/tsconfig` workspace is validated through its consumers.

`@effect/tsgo` patches the Oxlint and oxlint-tsgolint binaries bundled by Vite+ through the root `prepare` script on each `pnpm install`. The patch explicitly disables the native TypeScript integration and uses Vite+ for typechecking. The integration versions are pinned together because the patches target specific binaries.

The shared TypeScript config enables the Effect language-service plugin. Effect diagnostics run through Oxlint's recommended type-aware preset; plugin diagnostics are disabled to avoid duplicate reports during typechecking.

The `lint` and `fmt` blocks in `vite.config.ts` configure repository-wide linting and formatting. Vendored skills, public assets, dependencies, and generated output are excluded. Runtime-specific types and build entrypoints are added with their applications.

Vite+ owns linting, formatting, and workspace task execution. `pnpm exec vp` exposes the local CLI without a global installation. `pnpm build` builds the web app and `pnpm dev` starts its development server. `pnpm test` runs package tests. Future Vite and Vitest dependencies resolve to the versions bundled by Vite+ through workspace overrides.

`lint.options.typeAware` and `lint.options.typeCheck` enable the integrated type checker. `pnpm typecheck` runs that path with formatting and lint rules disabled; `pnpm check` runs all three checks together.

## Anti-slop rules

The generic anti-slop Oxlint plugin is vendored in `tools/oxlint/anti-slop`. Its 18 rules and native `oxc/no-accumulating-spread` rule run at error severity through `pnpm lint`. `@oxlint/plugins` is retained as the plugin authoring API and pinned to the version bundled by Vite+. Upgrade it with Vite+ and check `@effect/tsgo` compatibility.

Agent tooling directories and the vendored plugin are excluded from linting and formatting. The anti-slop Effect plugin enforces synchronous Schema codec and Option absence rules. The other bundled Effect rules remain disabled. `pnpm test:lint` runs executable rule regressions, and `pnpm test` runs those checks with workspace tests. The existing Effect-tsgo preset remains enabled except for its conflicting synchronous Schema preference.

[Plugin provenance and known limitations](tools/oxlint/anti-slop/UPSTREAM.md) record the exact source revision and the additional standalone vendor typecheck finding.

## Initial placement

Run `pnpm dev` and open `http://localhost:5173`. The index starts at seed 2025. **New board** advances to the next seed, wrapping the unsigned 32-bit maximum to zero. **Show topology** overlays the domain board's 54 shared vertices and 72 shared edges. The board includes the generated terrain, 18 number tokens, nine ports, six sea-frame sections, and the robber on its desert. The gallery shows all six terrain types and each building in four player colors. Choose three or four fixed seats. Place each settlement and its touching road on the marked board targets, or use the labeled target selector and Place button. With the keyboard, Tab to the selector, use arrows to choose, then Tab and Enter or Space to confirm. Focus returns to the selector after each piece.

The web app uses Foldkit's synchronous application runtime and stateless Button and Checkbox helpers. PixiJS draws the board from the game model's integer lattice without rebuilding topology. Foldkit sends board projections through a typed custom element to a scoped Effect renderer. Pixi objects stay inside the browser adapter. The board and gallery share the Woodland atlas artwork. Terrain SVG becomes a texture for each terrain type, while each board hex remains a separate sprite. The gallery retains SVG artwork. The adapter retains scene identities and accepts acknowledged highlight batches. See [the presentation contract and browser proof](docs/board-rendering.md#retained-presentation-requests).

Run `pnpm --filter @settle/web build` for a production build, then `pnpm --filter @settle/web preview` to serve it on port 5173. `pnpm --filter @settle/web test` runs the controls' Story specifications.

The browser Model owns one engine `Setup`. Native canvas attempts carry the presented generation, step, seat, and target into a synchronous engine transition. The app defaults to three seats. Changing the seat count or choosing **Restart setup** clears placements and resources on the same board. **New board** retains the seat count. Seat panels show remaining supplies, owned locations, and each initial resource count. The second settlement grants its adjacent productive resources immediately. The demo stops at **Setup complete** and preserves the final board.

Run `BOARD_TEST_ORIGIN=http://127.0.0.1:5173 node apps/web/test/verify-setup.mjs` with Playwright available to verify the public setup interface. Set `PLAYWRIGHT_MODULE` and `CHROMIUM_PATH` when the browser tools are installed outside this workspace. Evidence defaults to `/tmp/settle-setup-ui-evidence`.
