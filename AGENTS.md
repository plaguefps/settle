# Settle

A free, browser-based alternative to Settlers of Catan for 3–4 seats in private rooms (`/` creates a room, `/r/<code>` is the invite link). There is no local game mode.

## Guardrails

- Never run `alchemy deploy` without the operator's go.
- Never use CSS classes as test hooks; tests and browser journeys use roles, ids, and `data-slot`.
- Acceptance verification requires real browser input; use the `effect-ui` DevTools MCP (`dispatch`) only to inspect and reproduce.

## Toolchain

- Use `vp` / `vpr` (`vp install --frozen-lockfile`, `vpr dev`, `vp check --deny-warnings`, `vpr test`, `vpr build`).
- `vite-plus` must stay within the version range supported by the installed `@effect/tsgo`, and `@oxlint/plugins` must match Vite+'s bundled Oxlint.

## Tests

- Locally, run `vp check --deny-warnings` and only the unit/package tests that cover the code you changed (for example `vp run --filter @settle/<pkg> test` or `vp test related <files>`); leave full E2E (`vpr test:e2e`, `vpr test:browsers`) and full sweep runs (`SETTLE_TEST_SWEEP=full`) for CI.
- The room journeys (`apps/web/test/verify-rooms.mjs`) drive real browsers on a stack of their own: when verifying browser behavior locally, use Chromium alone with a single journey (`vpr test:chromium setup` or `vpr test:chromium parity`).
- Pull request CI runs targeted suites plus a Chromium `setup` smoke check when runtime code changes; merging to `main` runs the full sweep (`SETTLE_TEST_SWEEP=full` and Chromium, Firefox, and WebKit) before production deploys.
- Headless Firefox and WebKit play sound on the machine's speakers. A script of your own that launches them must cut them off as `verify-rooms.mjs` does.

## Authoritative docs and skills

- Effect UI (`effect/ui`): read `apps/web/node_modules/effect/AGENTS.md` and `ai-docs/src/90_ui/` — the installed package takes precedence over external docs.
- Browser verification: `.agents/skills/verify-settle/SKILL.md`.
- State-machine changes: run the matching `.agents/skills/verify-*-formal/SKILL.md` skill (`development`, `requests`, `session`, `seven`, `trade`).
