---
name: verify-settle
description: Drive the Settle web app the way a player does. Use when proving the lobby, a guest room, login, join, or a setup settlement on the local Vite server.
---

# Verify Settle

Settle's primary surface is the web page. A player opens the lobby, creates or joins a room, and places pieces on the board. There is no second app. Drive that page. Do not call `applyAction` or any other internal setter.

One `bun run dev` serves every browser context. A second server needs its own worktree, its own `.dev.vars` port, and its own `.wrangler/state`. Do not start a second server in the same directory.

## Launch

From the repo root, copy `.dev.vars.example` to `.dev.vars` when that file is missing. The example already points `BETTER_AUTH_URL` at `http://localhost:3000` and Turso at `http://127.0.0.1:8080`.

```bash
bunx playwright install chromium
bun run db:start
bun run db:migrate
bun run dev
```

`bun run db:start` is `turso dev --db-file local.db` and keeps running. Run migrate and dev in other terminals. Ready means `http://localhost:3000` returns the lobby and the button named `Create Room` can become enabled.

Record the pid of each process this run started. Teardown is in Cleanup.

## Doctor

Run this before driving whenever the page looks wrong. It is read-only.

```bash
curl -fsS http://localhost:3000 -o /dev/null
```

Then open `http://localhost:3000` and require a button named `Create Room` that is enabled. A disabled button means the guest identity is still resolving. Wait and check again. Do not drive a port that is not this run's server.

## Drive

Prefer accessible roles and names. The stable button names are `Create Room`, `Join Room`, `Add CPU opponent`, `Ready up`, `Start Game`, `Public room`, and `Roll dice`. `Public room` is the checkbox label. `Roll dice` is the dice button's accessible name.

The settlement and the road are board clicks. Look for an accessible name first. Click the canvas only after a fresh screenshot shows the highlighted vertex or edge. The board viewport is the `div` with class `cursor-grab`.

The scripted room path is one guest room through one setup settlement:

```bash
BASE_URL=http://localhost:3000 SHOT=/tmp/settle-verify/setup-settlement.png bun run drive:room
```

`BASE_URL` is the origin. `SHOT` is the png path. Success prints a line that starts with `drive-settle ok`.

Feature recipes live in `features/`. Read `features/README.md` before a proof, then follow the matching feature file. A proof that drives only one entry point is incomplete when the map lists others. One feature is enough to prove this skill the first time.

## Evidence

Exercise the real click path. Capture the action and the resulting state. For the scripted room path, keep the `drive-settle ok` line and the png at `SHOT`. The script also writes a sibling `*.before.png` immediately before a canvas click.

UI proof for the other features is a screenshot plus the visible heading or prompt named in that feature file. Save screenshots under `/tmp/settle-verify/`. Proof artifacts stay there through cleanup.

## Cleanup

Stop only the processes this run started, by pid. Close the Playwright browser the drive opened. Leave `local.db`, `.wrangler/state`, and every png under `/tmp/settle-verify/` in place. Never kill by process name.

After cleanup, the png at `SHOT` is still on disk.

## Helpers

`scripts/drive-settle.ts` is the helper. `package.json` script `drive:room` runs `bun scripts/drive-settle.ts`.

```bash
BASE_URL=http://localhost:3000 SHOT=/tmp/settle-verify/setup-settlement.png bun run drive:room
```

The script reads `BASE_URL` and `SHOT`. It creates a guest room, adds a CPU, readies, starts, and places one setup settlement. On success it prints a line that starts with `drive-settle ok` and writes the png from `SHOT`.

`isRoomPath` accepts a pathname of `/room/` plus an id and rejects `/`.

Keep this map honest with `/maintain-verification-skill` as the app changes.
