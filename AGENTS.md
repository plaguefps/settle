# Settle Instructions

## Verification commands

Run in this order after any code change (see `package.json` scripts):

```bash
bun run typecheck   # tsc --noEmit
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

### Environment prerequisites

After `bun install`, setup steps required before running the dev server:

1. **Create `.dev.vars`** at the project root (not committed). Copy from `.dev.vars.example` and replace dummy OAuth values with real credentials when available:

   ```bash
   BETTER_AUTH_SECRET=local-dev-secret-settle
   GOOGLE_CLIENT_ID=dummy-google-client-id
   GOOGLE_CLIENT_SECRET=dummy-google-client-secret
   DISCORD_CLIENT_ID=dummy-discord-client-id
   DISCORD_CLIENT_SECRET=dummy-discord-client-secret
   # Local auth overrides. `bun run dev` (Alchemy) loads this file on dev stages.
   BETTER_AUTH_URL=http://localhost:3000
   BETTER_AUTH_ALLOWED_HOSTS=localhost:3000,localhost
   # Local libSQL (`turso dev --db-file local.db`)
   TURSO_DATABASE_URL=http://127.0.0.1:8080
   TURSO_DATABASE_TOKEN=local-dev-turso-token
   ```

2. **Install the Turso CLI** (if not already installed):

   ```bash
   curl -sSfL https://get.tur.so/install.sh | bash
   ```

3. **Login to Turso** (if not already logged in):

   ```bash
   turso auth login --headless
   ```

4. **Start local libSQL** (persists to `local.db`):

   ```bash
   bun run db:start
   ```

5. **Apply auth migrations** (against `http://127.0.0.1:8080`):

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
bun run db:start

# Terminal 2
bun run dev   # Alchemy (`alchemy dev`): Vite + workerd on http://localhost:3000
```

`bun run dev` prints the local URL. The lobby is that origin. Authentication and room creation work immediately after migrations.

### Compatibility date caveat

The `compatibility.date` in `alchemy.run.ts` must not exceed the date supported by the installed workerd binary. If the dev server fails with `ERR_RUNTIME_FAILURE` mentioning "newest date supported by this server binary is …", lower `compatibility.date` in `alchemy.run.ts` to match that date and retry.

Production deploy is `bun run deploy` (`bun alchemy deploy`). It keeps the Worker name `settle` and the host `https://settle.plague.workers.dev`. Dev stages read bindings from `.dev.vars`. Other stages bind that public host as plain text and read the required secrets from the environment.
