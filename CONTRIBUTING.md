# Contributing to Settle

> **Note:** Settle is in active pre-release development and is not accepting external pull requests yet. An open-source license will be added prior to launch.

This guide covers local setup, repository layout, checks, and browser tests.

## Prerequisites

- Node.js matching `engines.node` in [package.json](package.json) (Node.js 26 recommended)
- The [Vite+](https://viteplus.dev) `vp` / `vpr` CLI
- `sqld`, the local database server that comes with the [Turso CLI](https://docs.turso.tech/cli/installation); you need no Turso account

## Local development

Install dependencies and start the full local stack (web app, Cloudflare room worker, and accounts database):

```sh
vp install --frozen-lockfile
vpr dev
```

Open the URL it prints (`http://localhost:5199` unless that port is taken).

- `vpr dev` starts the web client, the room worker and a local accounts database together. The database is a SQLite file under `.alchemy/accounts`; delete that directory while the stack is stopped to start over.
- `vpr dev:web` starts the web client alone (useful for UI work, though it cannot create rooms).

### Testing multiple seats on one machine

A seat belongs to the browser origin and profile that joined, and an account holds only one seat in a room. To play multiple seats locally, join as a guest: open each seat in a separate browser profile, or use `b.localhost`, `c.localhost`, and `d.localhost` on the same port.

### Signing in locally

The page offers to sign in with Discord only when the server has the credentials of a Discord app. Without them everyone is a guest, and everything else works. To sign in, add `http://localhost:5199/api/auth/callback/discord` to the redirects of an app in the [Discord Developer Portal](https://discord.com/developers/applications), and put its credentials in `.env` at the root of the repository, which Git ignores:

```sh
DISCORD_CLIENT_ID=…
DISCORD_CLIENT_SECRET=…
```

Discord accepts only the redirects it knows, so signing in needs the stack on port 5199.

### Changing the accounts tables

The tables are defined with [Drizzle](https://orm.drizzle.team), and each start or deploy applies the migrations in `apps/server/migrations`. Better Auth's own tables are generated. After changing its options, plugins or version, run these in `apps/server` and commit the result:

```sh
vpr schema:auth
vpr schema:migration
```

### Previewing a production build

```sh
vpr build
vp -C apps/web preview
```

Open the local URL printed by the preview command. The preview serves the built site alone, without the room worker.

## Deployments

`.github/workflows/deploy.yml` deploys with [Alchemy](https://alchemy.run). Each deployment is a stage with its own workers, rooms and accounts database.

| When                                        | Stage         | Address                                         |
| ------------------------------------------- | ------------- | ----------------------------------------------- |
| A pull request is opened or updated         | `pr-<number>` | `https://settle-pr-<number>.plague.workers.dev` |
| A commit reaches `effect-rewrite` or `main` | `preview`     | `https://settle-preview.plague.workers.dev`     |
| A commit reaches `main`                     | `prod`        | `https://settle.plague.workers.dev`             |

Closing or merging a pull request destroys its stage. GitHub runs no workflow for a pull request that conflicts with its base, so closing one of those leaves its stage behind. Destroy it by hand:

```sh
vp exec alchemy destroy --stage pr-<number> infra/alchemy.run.ts
```

Discord returns players only to addresses that its app lists, and a pull request's site is not one. So previews ask Discord to return them to `settle-preview`, the one preview that stays, and it sends them on, using Better Auth's [OAuth proxy](https://better-auth.com/docs/plugins/oauth-proxy). It keeps nothing of the player: their account is made in the pull request's own database. Previews and `localhost` share one Discord app, and production has its own.

The production database is protected, so Alchemy refuses to destroy `prod` and deletes nothing. To destroy it on purpose, first deploy without the two protections in `apps/server/src/persistence/accounts-database.ts`.

The workflow reads these repository secrets: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `TURSO_API_TOKEN`, `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` for production, and `PREVIEW_DISCORD_CLIENT_ID` and `PREVIEW_DISCORD_CLIENT_SECRET` for previews.

## Repository layout

- `apps/web` — Browser client (Effect UI, board renderer, audio)
- `apps/server` — Cloudflare Worker and `GameRoom` Durable Object
- `packages/game-model` — Shared domain types and board geometry
- `packages/game-engine` — Pure game rules and state transitions
- `packages/protocol` — Client/server message schemas
- `packages/bots` — Bot player decision logic
- `infra` — Alchemy stack configuration (`infra/alchemy.run.ts`)
- `tests/e2e` — End-to-end game play tests
- `docs` — Design docs, [roadmap](docs/roadmap.md), [bot behavior](docs/bots.md), [board setup](docs/board-setup.md), [board rendering](docs/board-rendering.md), [achievements](docs/achievements.md), and [formal TLA+ models](docs/formal/README.md)

## Checks and tests

Run the standard checks before opening a pull request:

```sh
vp check --deny-warnings              # formatting, lint, and typecheck
vpr test:unit                         # unit suites across workspaces (no browser or sqld)
vpr test:integ                        # server integration suite against local Alchemy + sqld
vpr test:e2e                          # in-process multi-tab e2e plays
vpr test                              # all non-browser suites (unit + integ + e2e)
SETTLE_TEST_SWEEP=full vpr test       # exhaustive flush and bot-seed matrices
vpr build                             # production build across all workspaces
```

### Browser tests

Room journeys (`apps/web/test/verify-rooms.mjs`) start their own local stack, drive real browser input, and stop the stack when finished:

```sh
vpr test:chromium          # parity and setup journeys in Chromium
vpr test:chromium setup    # run a single named journey (`setup`, `parity`, or `game`)
vpr test:browsers          # parity and setup across Chromium, Firefox, and WebKit
```

Pull request CI runs targeted suites for the files changed (plus `chromium setup` when runtime code changes; add the `ci:full` label to force a full sweep). Merging to `main` runs the full sweep (`SETTLE_TEST_SWEEP=full` and all three browsers) before production deploys.

### Testing conventions

- Never use CSS classes as test hooks; tests and browser journeys use ARIA roles, ids, and `data-slot`.
- When changing a core state machine (`development`, `requests`, `session`, `seven`, or `trade`), check the corresponding bounded TLA+ model under `docs/formal/`.

## Further reference

- [AGENTS.md](AGENTS.md) — Guardrails, toolchain constraints, and agent workflow references.
