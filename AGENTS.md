# Settle

A free, browser-based alternative to Settlers of Catan for 3–4 seats in private rooms (`/` creates a room, `/r/<code>` is the invite link). There is no local game mode.

## Guardrails

- Never run `alchemy deploy` without the operator's go.
- Never use CSS classes as test hooks; tests and browser journeys use roles, ids, and `data-slot`.
- Acceptance verification requires real browser input; use the `effect-ui` DevTools MCP (`dispatch`) only to inspect and reproduce.

## Toolchain

- Use `vp` / `vpr` (`vp install --frozen-lockfile`, `vpr dev`, `vp check --deny-warnings`, `vpr test`, `vpr build`).
- `vite-plus` must stay within the version range supported by the installed `@effect/tsgo`, and `@oxlint/plugins` must match Vite+'s bundled Oxlint.

## Browser tests

- `vpr test` uses no browser. The room journeys (`apps/web/test/verify-rooms.mjs`) do: `vpr test:chromium` and `vpr test:browsers` start their own stack, play them with real input, and stop it.
- While iterating, use Chromium alone, and name one journey if that is enough: `vpr test:chromium parity`.
- Run the full sweep, `vpr test:browsers` (Chromium, Firefox and WebKit), once, when the work is finished. CI runs it on every pull request.
- Headless Firefox and WebKit play sound on the machine's speakers. A script of your own that launches them must cut them off as `verify-rooms.mjs` does.

## Authoritative docs and skills

- Effect UI (`effect/ui`): read `apps/web/node_modules/effect/AGENTS.md` and `ai-docs/src/90_ui/` — the installed package takes precedence over external docs.
- Browser verification: `.agents/skills/verify-settle/SKILL.md`.
- State-machine changes: run the matching `.agents/skills/verify-*-formal/SKILL.md` skill (`development`, `requests`, `session`, `seven`, `trade`).
