# Settle — Catan on Cloudflare

Browser-based Settlers of Catan clone built with TanStack Start, Durable Objects, and WebSockets.

## Stack

- **Frontend:** TanStack Start, React 19, Tailwind CSS, HTML Canvas board
- **Backend:** Cloudflare Workers, Durable Objects (UserSession, GameRoom, LobbyRegistry), D1 + Better Auth
- **Errors:** Effect Schema tagged errors with inferred error channels per workflow

## Development

```bash
bun install
cp .dev.vars.example .dev.vars   # fill in OAuth credentials when available
bun run db:migrate:local         # apply auth schema to local D1
bun run dev                      # http://localhost:3000
bun run test
bun run build                    # requires BETTER_AUTH_URL
```

### Local D1 setup

```bash
bun run db:migrate:local
```

To wipe local D1 state and regenerate the auth migration from the Drizzle schema:

```bash
bun run db:reset
```

## Production deploy

1. **Create D1** and put the UUID in `wrangler.jsonc` → `d1_databases[0].database_id`:

   ```bash
   bunx wrangler d1 create settle-main
   ```

2. **Set Worker secrets** (required — deploy fails if missing):

   ```bash
   bunx wrangler secret put BETTER_AUTH_SECRET    # openssl rand -base64 32
   bunx wrangler secret put GOOGLE_CLIENT_ID
   bunx wrangler secret put GOOGLE_CLIENT_SECRET
   bunx wrangler secret put DISCORD_CLIENT_ID
   bunx wrangler secret put DISCORD_CLIENT_SECRET
   ```

3. **Apply remote D1 migrations**:

   ```bash
   bun run db:migrate:remote
   ```

4. **Set Worker vars** in the dashboard (or Wrangler): `BETTER_AUTH_URL=https://your.domain`, and optionally `BETTER_AUTH_ALLOWED_HOSTS` (comma-separated; supports wildcards like `*-settle.plague.workers.dev`).

5. **Deploy** (build needs `BETTER_AUTH_URL` for the client bake-in; Wrangler fails if `secrets.required` are missing):

   ```bash
   BETTER_AUTH_URL=https://your.domain bun run deploy
   ```

6. Register OAuth redirect URIs for `https://your.domain/api/auth/callback/google` and `.../discord`.

## Architecture

- **Lobby (`/`)** — create/join public rooms, auth, friend presence via User DO WebSocket
- **Room (`/room/$roomId`)** — pre-game lobby + live game via GameRoom DO WebSocket
- **GameRoomDO** — authoritative game state, validates all actions via `applyAction()`
- **Board** — server-generated terrain/numbers/ports; client renders from shared topology constants

## Game rules (base 3–4 player)

- 2–4 players per room (min 2 to start)
- Full setup snake-draft, production, building, robber, trades, dev cards, longest road, largest army
- 10 VP to win (configurable 8–14)
