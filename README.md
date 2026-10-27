# Settle

Settle's rewrite uses Bun workspaces and Turborepo. The workspace directories and dependencies are scaffolded; application code and tooling setup follow separately.

## Workspaces

| Directory | Package | Responsibility |
| --- | --- | --- |
| `apps/web` | `@settle/web` | Foldkit UI, Pixi canvas, browser connections, and audio |
| `apps/server` | `@settle/server` | Cloudflare Worker, authentication, Durable Objects, and persistence |
| `packages/game-model` | `@settle/game-model` | Shared IDs, commands, topology, and viewer-state schemas |
| `packages/protocol` | `@settle/protocol` | Versioned HTTP and WebSocket contracts |
| `packages/game-engine` | `@settle/game-engine` | Headless Ritmo runtime, rules, projections, and snapshots |
| `packages/bots` | `@settle/bots` | Bot planning and heuristics |
| `packages/tsconfig` | `@settle/tsconfig` | Shared TypeScript configuration |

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

Empty source directories contain `.gitkeep` files so Git preserves the structure. Build entrypoints, runtime dependencies, and linting and formatting configuration are deferred to subsequent setup.
