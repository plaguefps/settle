# Project overview

Settle is a browser-based Settlers of Catan clone running entirely on Cloudflare's edge platform. It is a single full-stack service: a Vite dev server with `@cloudflare/vite-plugin` that runs the Cloudflare Workers runtime (Miniflare) locally, serving both the React frontend and all backend Durable Objects + D1 database.

## Development stage

This project is an **early-development prototype**. Prefer simple, direct changes over migration layers or compatibility shims. Agents should **not** worry about backwards compatibility or breaking changes unless the user explicitly asks for them.

## Verification commands

Run in this order after any code change (see `package.json` scripts):

```bash
bun run typecheck   # tsgo --noEmit
bun run lint        # oxlint (warnings are expected; 0 errors = pass)
bun run fmt         # oxfmt (auto-formats in place)
bun run test        # vitest run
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

## Starting the dev server

```bash
bun run dev         # Vite + Miniflare on http://localhost:3000
```

The `.dev.vars` file must exist at the project root with:

```
BETTER_AUTH_SECRET=<any-string>
BETTER_AUTH_URL=http://localhost:3000
```

If `.dev.vars` is missing, create it before starting the server. Any non-empty string works for `BETTER_AUTH_SECRET` in local dev.

## Local D1 database

The local D1 database lives in `.wrangler/state/`. If it is empty or missing, seed it:

```bash
bunx wrangler d1 execute settle-db --local --file=./drizzle/0000_init.sql
```

This is idempotent (`CREATE TABLE IF NOT EXISTS`). The dev server auto-creates the `.wrangler/` directory on first run, but auth/user features require the schema to be present.

## Gotchas

- The linter (`oxlint`) produces ~18 warnings (mostly conditional expects in tests). These are pre-existing and do not fail the lint step.
- Type checking uses `tsgo` (the native TypeScript compiler preview from `@typescript/native-preview`), not `tsc`.
- Formatting uses `oxfmt`, not Prettier.
- The project uses `bun` as its package manager (`packageManager: bun@1.3.14` in `package.json`). Do not use npm/pnpm/yarn.
- `.dev.vars` is the Wrangler convention for local secrets and is **not** committed to git. Regenerate it in each fresh environment.

## Cursor Cloud specific instructions

### Environment prerequisites

After `bun install`, two setup steps are required before running the dev server:

1. **Create `.dev.vars`** at the project root (not committed):
   ```
   BETTER_AUTH_SECRET=local-dev-secret-settle
   BETTER_AUTH_URL=http://localhost:3000
   ```
2. **Seed the D1 database** (idempotent):
   ```bash
   bunx wrangler d1 execute settle-db --local --file=./drizzle/0000_init.sql
   ```

### Starting the dev server

```bash
bun run dev   # Vite + Miniflare on http://localhost:3000
```

The server takes ~4 seconds for initial startup. Authentication and room creation work immediately after seeding.

### Compatibility date caveat

The `compatibility_date` in `wrangler.jsonc` must not exceed the date supported by the installed `wrangler` binary. If the dev server fails with `ERR_RUNTIME_FAILURE` mentioning "newest date supported by this server binary is …", lower `compatibility_date` in `wrangler.jsonc` to match that date and retry.
