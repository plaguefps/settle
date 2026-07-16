## Development stage

This project is an **early-development prototype**. Prefer direct changes over migration layers or compatibility shims. You should **NOT** worry about backwards compatibility or breaking changes unless the user explicitly asks for/cautions them.

## Verification commands

Run in this order after any code change (see `package.json` scripts):

```bash
bun run typecheck   # tsgo --noEmit
bun run lint        # oxlint (warnings are expected; 0 errors = pass)
bun run fmt         # oxfmt (auto-formats in place)
bun run test        # bun test
```

### Expectations

- Do not skip these steps for "small" edits — run them unless the user explicitly says not to
- If `lint` reports issues, fix them (use `bun run lint:fix` when appropriate) and re-run `lint`
- If `fmt` reformats files, include those changes in the result
- If `test` fails, fix the regression or explain why it is unrelated only when clearly pre-existing and the user did not ask for a fix

### When to skip

- Question-only or review-only tasks with no file edits
- The user explicitly asks to skip verification
- Docs-only changes with no TypeScript/test impact (still run checks if TS or tests were touched)

Report a brief summary of pass/fail for each command when done.

## Cursor Cloud specific instructions

### Auth database cutover (D1 → Turso)

Auth storage is **Turso/libSQL**, not Cloudflare D1. This is a **destructive prototype reset**: there is no D1→Turso data migration. Existing D1 users/sessions are discarded. Local LobbyRegistry Durable Object SQLite is also reset when you wipe Miniflare state (see `db:reset` below)—do not expect old DO migration history to carry forward.

### Environment prerequisites

After `bun install`, setup steps required before running the dev server:

1. **Create `.dev.vars`** at the project root (not committed). Copy from `.dev.vars.example` and replace dummy OAuth values with real credentials when available:

   ```bash
   BETTER_AUTH_SECRET=local-dev-secret-settle
   GOOGLE_CLIENT_ID=dummy-google-client-id
   GOOGLE_CLIENT_SECRET=dummy-google-client-secret
   DISCORD_CLIENT_ID=dummy-discord-client-id
   DISCORD_CLIENT_SECRET=dummy-discord-client-secret
   # Vite client bake-in (Worker uses wrangler.jsonc vars.BETTER_AUTH_URL)
   BETTER_AUTH_URL=http://localhost:3000
   # Local libSQL (`turso dev --db-file local.db`)
   TURSO_DATABASE_URL=http://127.0.0.1:8080
   TURSO_DATABASE_TOKEN=local-dev-turso-token
   ```

2. **Start local libSQL** (persists to `local.db`):

   ```bash
   turso dev --db-file local.db
   ```

3. **Apply auth migrations** (against `http://127.0.0.1:8080`):

   ```bash
   bun run db:migrate
   ```

   To wipe local auth DB **and** Miniflare DO state (lobby registry SQLite), stop `turso dev`, then:

   ```bash
   bun run db:reset          # deletes local.db* and .wrangler/state
   turso dev --db-file local.db
   bun run db:migrate
   ```

### Starting the dev server

```bash
# Terminal 1
turso dev --db-file local.db

# Terminal 2
bun run dev   # Vite + Miniflare on http://localhost:3000
```

The server takes ~4 seconds for initial startup. Authentication and room creation work immediately after migrations.

### Compatibility date caveat

The `compatibility_date` in `wrangler.jsonc` must not exceed the date supported by the installed `wrangler` binary. If the dev server fails with `ERR_RUNTIME_FAILURE` mentioning "newest date supported by this server binary is …", lower `compatibility_date` in `wrangler.jsonc` to match that date and retry.
