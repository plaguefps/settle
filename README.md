# Settle

Settle's rewrite uses Bun workspaces and Turborepo. The workspace directories and dependencies are scaffolded; application code follows separately.

## Workspaces

| Directory              | Package               | Responsibility                                                      |
| ---------------------- | --------------------- | ------------------------------------------------------------------- |
| `apps/web`             | `@settle/web`         | Foldkit UI, Pixi canvas, browser connections, and audio             |
| `apps/server`          | `@settle/server`      | Cloudflare Worker, authentication, Durable Objects, and persistence |
| `packages/game-model`  | `@settle/game-model`  | Shared IDs, commands, topology, and viewer-state schemas            |
| `packages/protocol`    | `@settle/protocol`    | Versioned HTTP and WebSocket contracts                              |
| `packages/game-engine` | `@settle/game-engine` | Headless Ritmo runtime, rules, projections, and snapshots           |
| `packages/bots`        | `@settle/bots`        | Bot planning and heuristics                                         |
| `packages/tsconfig`    | `@settle/tsconfig`    | Shared TypeScript configuration                                     |

## Dependency direction

```text
web         -> game-model, protocol
server      -> game-model, protocol, game-engine, bots
protocol    -> game-model
bots        -> game-model, game-engine
game-engine -> game-model
```

Applications compose internal packages. Internal packages do not depend on applications. All application and domain workspaces reference `@settle/tsconfig` as a development dependency.

The browser receives viewer projections. The server owns authoritative room state, deadlines, and randomness. Bot commands follow the same validation path as player commands.

## Application directories

`apps/web/src` contains `app`, `features`, `canvas`, `connections`, `audio`, and `ui`.

`apps/server/src` contains `auth`, `persistence`, `layers`, and `durable-objects`. Each Durable Object has its own directory: `lobby-registry`, `user-session`, and `game-room`.

`infra` holds deployment composition. `tests/e2e` holds cross-application scenarios; package tests live with their package.

`public` retains the existing game assets. The web build's asset configuration is deferred to application setup.

Empty feature directories contain `.gitkeep` files so Git preserves the structure. Each source workspace has an empty module entrypoint so its typecheck runs before application code exists. Internal packages export that entrypoint as TypeScript source.

## Tooling commands

Run these commands from the repository root after `bun install`:

| Command                | Purpose                                                  |
| ---------------------- | -------------------------------------------------------- |
| `bun run typecheck`    | Check root tooling and all source workspaces with tsrs   |
| `bun run lint`         | Lint the monorepo with Oxlint; warnings fail the command |
| `bun run lint:fix`     | Apply automatic lint fixes                               |
| `bun run format`       | Format the monorepo with Oxfmt                           |
| `bun run format:check` | Check formatting without writing files                   |
| `bun run check`        | Run typechecking, linting, and formatting checks         |

`tsrs` is pinned to `0.20.0-ts7.1.0-beta` and replaces `tsc`. Each source workspace has a `typecheck` script and a `tsconfig.json` extending `@settle/tsconfig`. The browser configuration adds DOM libraries; the base configuration has no ambient runtime types.

The root typecheck covers TypeScript configuration files, infrastructure, scripts, and end-to-end tests. The JSON-only `@settle/tsconfig` workspace is validated through its consumers.

`@effect/tsgo` patches tsrs, Oxlint, and oxlint-tsgolint through the root `prepare` script on each `bun install`. The patch explicitly disables the native TypeScript integration and keeps tsrs as the typechecker. The integration versions are pinned together because the patches target specific binaries.

The shared TypeScript config enables the Effect language-service plugin. Effect diagnostics run through Oxlint's recommended type-aware preset; plugin diagnostics are disabled to avoid duplicate reports during typechecking.

`oxlint.config.ts` and `oxfmt.config.ts` configure repository-wide linting and formatting. Vendored skills, public assets, dependencies, and generated output are excluded. Runtime-specific types and build entrypoints are added with their applications.

## Anti-slop rules

The generic anti-slop Oxlint plugin is vendored in `tools/oxlint/anti-slop`. Its 18 rules and native `oxc/no-accumulating-spread` rule run at error severity through `bun run lint`. `@oxlint/plugins` is pinned to the same version as Oxlint; upgrade them together and check `@effect/tsgo` compatibility.

Agent tooling directories and the vendored plugin are excluded from linting and formatting. The optional anti-slop Effect plugin is bundled but remains disabled until a workspace directly depends on `effect` or its rules are explicitly requested. The existing Effect-tsgo preset remains enabled.

[Plugin provenance and known limitations](tools/oxlint/anti-slop/UPSTREAM.md) record the exact source revision and the additional standalone vendor typecheck finding.
