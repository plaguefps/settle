# Settle — Catan on Cloudflare

Browser-based Settlers of Catan clone built with TanStack Start, Durable Objects, and WebSockets.

## Stack

- **Frontend:** TanStack Start, React 19, Tailwind CSS, HTML Canvas board
- **Backend:** Cloudflare Workers, Durable Objects (UserSession, GameRoom, LobbyRegistry), D1 + Better Auth
- **Errors:** Effect Schema tagged errors with inferred error channels per workflow

## Development

```bash
bun install
bun run dev          # http://localhost:3000
bun run test         # bun:test (board generation + game rules)
bun run build        # Production build
bun run deploy       # Deploy to Cloudflare Workers
```

### Local D1 setup

```bash
wrangler d1 execute settle-db --local --file=./src/backend/db/drizzle/0000_init.sql
```

## Architecture

- **Lobby (`/`)** — create/join public rooms, auth, friend presence via User DO WebSocket
- **Room (`/room/$roomId`)** — pre-game lobby + live game via GameRoom DO WebSocket
- **GameRoomDO** — authoritative game state, validates all actions via `applyAction()`
- **Board** — server-generated terrain/numbers/ports; client renders from shared topology constants

## Game rules (base 3–4 player)

- 2–4 players per room (min 2 to start)
- Full setup snake-draft, production, building, robber, trades, dev cards, longest road, largest army
- 10 VP to win (configurable 8–14)
