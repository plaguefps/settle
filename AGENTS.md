# AGENTS.md

## Cursor Cloud specific instructions

### Project overview

Settle is a browser-based Settlers of Catan clone running entirely on Cloudflare's edge platform. It is a single full-stack service: a Vite dev server with `@cloudflare/vite-plugin` that runs the Cloudflare Workers runtime (Miniflare) locally, serving both the React frontend and all backend Durable Objects + D1 database.

### Verification commands

Run in this order after any code change (see `package.json` scripts):

```bash
bun run typecheck   # tsgo --noEmit
bun run lint        # oxlint (warnings are expected; 0 errors = pass)
bun run fmt         # oxfmt (auto-formats in place)
bun run test        # vitest run
```

### Starting the dev server

```bash
bun run dev         # Vite + Miniflare on http://localhost:3000
```

The `.dev.vars` file must exist at the project root with:

```
BETTER_AUTH_SECRET=<any-string>
BETTER_AUTH_URL=http://localhost:3000
```

If `.dev.vars` is missing, create it before starting the server. Any non-empty string works for `BETTER_AUTH_SECRET` in local dev.

### Local D1 database

The local D1 database lives in `.wrangler/state/`. If it is empty or missing, seed it:

```bash
bunx wrangler d1 execute settle-db --local --file=./drizzle/0000_init.sql
```

This is idempotent (`CREATE TABLE IF NOT EXISTS`). The dev server auto-creates the `.wrangler/` directory on first run, but auth/user features require the schema to be present.

### Gotchas

- The linter (`oxlint`) produces ~28 warnings (mostly floating promises in Durable Object constructors). These are pre-existing and do not fail the lint step.
- Type checking uses `tsgo` (the native TypeScript compiler preview from `@typescript/native-preview`), not `tsc`.
- Formatting uses `oxfmt`, not Prettier.
- The project uses `bun` as its package manager (`packageManager: bun@1.3.14` in `package.json`). Do not use npm/pnpm/yarn.
- `.dev.vars` is the Wrangler convention for local secrets and is **not** committed to git. Regenerate it in each fresh environment.
