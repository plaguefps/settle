# Project overview

`Settle` is a browser-based version of the popular board game `Settlers of Catan` running entirely on Cloudflare.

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

### Environment prerequisites

After `bun install`, two setup steps are required before running the dev server:

1. **Create `.dev.vars`** at the project root (not committed). Copy from `.dev.vars.example` and replace dummy OAuth values with real credentials when available:

   ```
   BETTER_AUTH_SECRET=local-dev-secret-settle
   BETTER_AUTH_URL=http://localhost:3000
   GOOGLE_CLIENT_ID=dummy-google-client-id
   GOOGLE_CLIENT_SECRET=dummy-google-client-secret
   DISCORD_CLIENT_ID=dummy-discord-client-id
   DISCORD_CLIENT_SECRET=dummy-discord-client-secret
   ```

   Register these OAuth redirect URIs in each provider's developer console:
   - Google: `http://localhost:3000/api/auth/callback/google`
   - Discord: `http://localhost:3000/api/auth/callback/discord`

2. **Seed the D1 database** (idempotent):

   ```bash
   bun run db:seed
   ```

   To wipe local D1 state and regenerate auth migrations from the Drizzle schema:

   ```bash
   bun run db:reset
   ```

### Starting the dev server

```bash
bun run dev   # Vite + Miniflare on http://localhost:3000
```

The server takes ~4 seconds for initial startup. Authentication and room creation work immediately after seeding.

### Compatibility date caveat

The `compatibility_date` in `wrangler.jsonc` must not exceed the date supported by the installed `wrangler` binary. If the dev server fails with `ERR_RUNTIME_FAILURE` mentioning "newest date supported by this server binary is …", lower `compatibility_date` in `wrangler.jsonc` to match that date and retry.
