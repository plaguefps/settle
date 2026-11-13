# Settle state-machine verification

Five local skills pair small TLA+ models with tests of the real TypeScript code. Each skill owns its check entry point under `scripts/` and its model, config, and chart view under `references/`. The session skill owns the shared runner, the serial all-checks entry point, and the renderer for these documentation pages. TLC 1.7.4 explores action orderings because stale delivery, retry, and phase ownership are the primary risks. The models are abstractions; the tests provide examples of their correspondence with the engine and Foldkit updates. This is not a proof that the TypeScript implementation refines the models.

| Subsystem         | Skill                                                                                | Promise                                                   | Model states | Mermaid                                    |
| ----------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------- | -----------: | ------------------------------------------ |
| Session           | [verify-session-formal](../../.agents/skills/verify-session-formal/SKILL.md)         | Atomic final-placement handoff; paid builds follow a roll |           42 | [Placement and turns](session/chart.mmd)   |
| Request lifecycle | [verify-requests-formal](../../.agents/skills/verify-requests-formal/SKILL.md)       | Only the current request completes                        |           16 | [Request recovery](requests/chart.mmd)     |
| Seven             | [verify-seven-formal](../../.agents/skills/verify-seven-formal/SKILL.md)             | Ordered discards, locked victim, conserved resources      |           17 | [Resolve a seven](seven/chart.mmd)         |
| Trade             | [verify-trade-formal](../../.agents/skills/verify-trade-formal/SKILL.md)             | Only recipient acceptance transfers conserved cards       |           37 | [Bilateral trade](trade/chart.mmd)         |
| Development       | [verify-development-formal](../../.agents/skills/verify-development-formal/SKILL.md) | One ready action card per turn                            |           84 | [Development cards](development/chart.mmd) |

[Open the interactive charts](flows.html). Each chart has a self-contained SVG beside its Mermaid source. Each `report.md` records the statechart run. All configured invariants pass; no current-code finding was established in this scope.

## Run the checks

Install project dependencies with `vp install --frozen-lockfile`. Install mise and put it on PATH; the runner provisions checksum-pinned TLC 1.7.4 and Temurin Java 25. Alternatively, set `JAVA` and `TLA2TOOLS` to existing binary and jar paths. Use the Node version range in the root manifest.

```sh
node .agents/skills/verify-session-formal/scripts/check-all.mjs
node .agents/skills/verify-seven-formal/scripts/check.mjs
```

Run the mutation checks serially in disposable workspace copies:

```sh
FORMAL_KEEP_SCRATCH=1 node .agents/skills/verify-session-formal/scripts/check-all.mjs --mutations
```

This command requires each broken model to violate an invariant, each broken engine to fail a behavior test, and the restored baseline to pass. Request and session checks also run `apps/web/src/main.story.test.ts` and require app mutations to fail that suite. Each checker copies the workspace and runs `vp install --frozen-lockfile` there before changing copied source. Working source is never modified, even on cancellation. The install reuses the package cache and may need network access for missing packages. Retained scratch logs contain test failure details.

| Mutation                                        | Required observable failure                                   |
| ----------------------------------------------- | ------------------------------------------------------------- |
| Disable engine token freshness                  | Stale turn delivery is accepted or yields the wrong rejection |
| Disable pending-board request equality          | An out-of-order board result replaces current state           |
| Add discarded cards instead of subtracting      | Discarded hand has the wrong count                            |
| Credit both trading participants                | Per-resource hand deltas or snapshot validation fail          |
| Weaken action-card rejection from OR to AND     | A used allowance or unavailable card is accepted              |
| Require before-roll timing for ordinary actions | Legitimate after-roll builds fail                             |
| Disable final-placement handoff                 | Story remains placing and never schedules the deck shuffle    |

These failures are deliberate controls, not findings against the restored product. Mutation success establishes sensitivity to these changes, not complete mutation coverage.

To verify cancellation safety on a POSIX system, run `node .agents/skills/verify-session-formal/scripts/test-cancellation.mjs`. It sends SIGINT and SIGTERM after a real mutation starts in the sandbox and checks that working source stays unchanged.

## Regenerate a chart

Read the statechart skill before interpreting results or changing presentation. Its supported source is [PlagueFPS/skills at d060767](https://github.com/PlagueFPS/skills/tree/d060767cb01ea149f576ce1b2cc74d6db691b542/pstack/statechart). Install that revision outside this repository; Node must satisfy this repository's manifest, and `mise` must be on PATH. The first run provisions TLC 1.7.4 and Java through mise and needs network access. The formal checks above run independently of this chart dependency.

From the repository root:

```sh
dependencies=$(mktemp -d /tmp/settle-chart-tools.XXXXXX)
git clone https://github.com/PlagueFPS/skills.git "$dependencies/skills"
git -C "$dependencies/skills" checkout d060767cb01ea149f576ce1b2cc74d6db691b542
cat "$dependencies/skills/pstack/statechart/SKILL.md"

scratch=$(mktemp -d /tmp/settle-session-chart.XXXXXX)
cp .agents/skills/verify-session-formal/references/Session.tla .agents/skills/verify-session-formal/references/Session.cfg .agents/skills/verify-session-formal/references/view.mjs "$scratch/"
"$dependencies/skills/pstack/statechart/scripts/statechart" "$scratch/Session.tla" --config "$scratch/Session.cfg" --view "$scratch/view.mjs" --out "$scratch/result"
```

Repeat with the corresponding skill’s `references/` directory and module (`Requests`, `Seven`, `Trade`, or `Development`). Review the new report before replacing the checked-in Mermaid and report. The charts hide idle/rejected inputs and steps that stay in the same visible state: repeated placements and discards, purchases, and builds. Counters remain visible because they swap the recipient.

To regenerate the SVGs and interactive HTML after replacing Mermaid files, install `pele@1.9.0` outside the repository and pass its module path:

```sh
npm install --prefix /tmp/settle-pele --save-exact pele@1.9.0
node .agents/skills/verify-session-formal/scripts/render.mjs /tmp/settle-pele/node_modules/pele/dist/pele.js
vp fmt --write docs/formal
```

## Scope and maintenance

The request model permits one restart and bounded revisions. Seven uses two obligated seats and one abstract resource. Trade models one projected resource in one negotiation among three seats. Development uses two abstract turns and a small ready/new inventory. Session checks both 12- and 16-piece placement counts. The skills document exact bounds, assumptions, code symbols, source sync commit, and exclusions.

The models do not prove legal board geometry, all resource accounting, score computation, randomness, revision exhaustion, rendering, or network behavior. Concrete engine suites cover examples beyond these bounds. Victory arrows assume a qualifying own-turn action; they do not prove the score threshold. All models admit unchanged steps for idle users or rejected input, so `NoDeadlock` is not a progress guarantee. No temporal liveness property is checked.

Use `/maintain-formal-verification-skill` when covered code changes without updating these models. Advance each skill's sync commit only after reviewing correspondence, running checks and mutations, and regenerating its chart.
