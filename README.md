# Settle — Catan on Cloudflare

Browser-based Settlers of Catan clone built with TanStack Start, the Cloudflare Agents SDK, and WebSockets.

## Stack

- **Frontend:** TanStack Start, React 19, Tailwind CSS, HTML Canvas board
- **Backend:** Cloudflare Workers, Agents SDK (`GameRoom`, `UserSession`, `LobbyRegistry` in `src/server/durable-objects/`), D1 + Better Auth
- **Errors:** better-result tagged errors end-to-end

## Development

```bash
bun install
bun run dev          # http://localhost:3000
bun run test         # Vitest (board generation + game rules)
bun run build        # Production build
bun run deploy       # Deploy to Cloudflare Workers
```

### Local D1 setup

```bash
wrangler d1 execute settle-db --local --file=./drizzle/0000_init.sql
```

## Architecture

- **Lobby (`/`)** — create/join public rooms, auth, reconnect banner via `/agents/user-session/{userId}`
- **Room (`/room/$roomId`)** — pre-game lobby + live game via `/agents/game-room/{roomId}`
- **GameRoom** — authoritative game state in DO storage; synced `{ revision }` only; per-viewer views via `@callable` RPC
- **Board** — server-generated terrain/numbers/ports; client renders from shared topology constants

## Game rules (base 3–4 player)

- 2–4 players per room (min 2 to start)
- Full setup snake-draft, production, building, robber, trades, dev cards, longest road, largest army
- 10 VP to win (configurable 8–14)
