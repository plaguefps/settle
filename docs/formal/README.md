# Settle state-machine verification

Five local skills pair small TLA+ models with tests of the real TypeScript code. Each skill owns its check entry point under `scripts/` and its model, config, and chart view under `references/`. The session skill owns the shared runner, the serial all-checks entry point, and the renderer for these documentation pages. TLC 1.7.4 explores action orderings because stale delivery, duplicate commands, event atomicity, and phase ownership are the primary risks. The models are abstractions; the tests provide examples of their correspondence with the engine, the `GameRoom` Durable Object, and the browser client. This is not a proof that the TypeScript implementation refines the models.

Play runs only through rooms. The room in `apps/server` runs the engine, draws all randomness, and stores one record per accepted transition; each browser holds only its own seat's view. Two models now describe the room and its clients, and three describe engine rules the room calls unchanged.

| Subsystem     | Skill                                                                                | Corresponds to                    | Promise                                                                           | Model states | Mermaid                                    |
| ------------- | ------------------------------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------- | -----------: | ------------------------------------------ |
| Room event    | [verify-session-formal](../../.agents/skills/verify-session-formal/SKILL.md)         | Room `step`/`settle`/save, engine | Stored records are settled; the final placement starts the game; build after roll |           85 | [Lobby to turns](session/chart.mmd)        |
| Room commands | [verify-requests-formal](../../.agents/skills/verify-requests-formal/SKILL.md)       | Room, engine token, web client    | Only current, own-seat commands apply; tabs adopt only newer views                |          372 | [Room commands](requests/chart.mmd)        |
| Seven         | [verify-seven-formal](../../.agents/skills/verify-seven-formal/SKILL.md)             | Engine                            | Simultaneous discards in any order, locked victim, conserved resources            |           18 | [Resolve a seven](seven/chart.mmd)         |
| Trade         | [verify-trade-formal](../../.agents/skills/verify-trade-formal/SKILL.md)             | Engine                            | Only recipient acceptance transfers conserved cards                               |           37 | [Bilateral trade](trade/chart.mmd)         |
| Development   | [verify-development-formal](../../.agents/skills/verify-development-formal/SKILL.md) | Engine                            | One ready action card per turn                                                    |           84 | [Development cards](development/chart.mmd) |

[Open the interactive charts](flows.html). Each chart has a self-contained SVG beside its Mermaid source. Each `report.md` records the statechart run. All configured invariants pass; no current-code finding was established in this scope.

Retired with local hot-seat: the board request generation check, the client-side deck shuffle and dice request lifecycles, and restart invalidation. None of them exists any more: the room creates its board once, draws inside the event that needs the draw, and never restarts a generation. The engine still exports deck, dice, and theft failure and retry paths and tests them in its own suites, but no room path reaches them. The seven model keeps its failed-draw branch because it describes that engine path; its skill says the room never takes it.

## Run the checks

Install project dependencies with `vp install --frozen-lockfile`. Install mise and put it on PATH; the runner provisions checksum-pinned TLC 1.7.4 and Temurin Java 25. Alternatively, set `JAVA` and `TLA2TOOLS` to existing binary and jar paths. Use the Node version range in the root manifest. The checks run engine, room, and client unit and Story suites; they do not boot the local stack.

```sh
node .agents/skills/verify-session-formal/scripts/check-all.mjs
node .agents/skills/verify-seven-formal/scripts/check.mjs
```

Run the mutation checks serially in disposable workspace copies:

```sh
FORMAL_KEEP_SCRATCH=1 node .agents/skills/verify-session-formal/scripts/check-all.mjs --mutations
```

This command requires each broken model to violate an invariant, each broken source file to fail every named test, and the restored baseline to pass. Each checker copies the workspace and runs `vp install --frozen-lockfile` there before changing copied source. Working source is never modified, even on cancellation. A drifted mutation anchor fails before any copy. The install reuses the package cache and may need network access for missing packages. Retained scratch logs contain test failure details.

| Checker     | Source mutation                                               | Must fail                                                                                                         |
| ----------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Session     | Engine: ordinary actions require before-roll timing           | `awards.test.ts`: two award and victory cases                                                                     |
| Session     | Room: `step` never starts the game after the final placement  | `room-event.test.ts`: final placement stored as a started game, three and four seats                              |
| Session     | Room: `settle` returns without drawing                        | `room-event.test.ts`: final placement (three seats) and roll settled in the same event                            |
| Requests    | Engine: `rejectToken` skips the generation and revision check | `turn.test.ts`: stale, wrong-seat, wrong-phase and restarted delivery                                             |
| Requests    | Room: `step` drops the turn attempt `wrong-seat` check        | `room-state.test.ts`: another seat's offered attempts are rejected before the engine                              |
| Requests    | Room: `viewFor` projects the host's game view for every seat  | `room-state.test.ts`: each seat gets exactly its own hand and held cards; each view is for its seat alone         |
| Requests    | Client: `isNewer` uses greater-or-equal                       | `room.test.ts`: strictly newer view order; `online.story.test.ts`: reconnect snapshot of the held view is dropped |
| Seven       | Engine: discard adds cards instead of subtracting             | `seven.test.ts`: three- and four-seat discards in every order                                                     |
| Seven       | Engine: discard token is the current revision, not the window | `seven.test.ts`: every-order discards, and stale, duplicate and closed-window rejections                          |
| Seven       | Engine: the first discard moves to the robber                 | `seven.test.ts`: three- and four-seat discards in every order                                                     |
| Seven       | Engine: drop the owing-seat check                             | `seven.test.ts`: every-order discards, and stale, duplicate and closed-window rejections                          |
| Trade       | Engine: credit both trading participants                      | `negotiation.test.ts`: atomic multi-resource payments in both orientations                                        |
| Development | Engine: action-card rejection OR becomes AND                  | `development.test.ts`: ready/new separation with allowance, and promotion only at turn end                        |

Each checker also runs model mutations: build before rolling, save with a draw pending, and a final placement that keeps placing (session); a stale token, a trusted frame seat, and adopting an equal view (requests); a discard that adds cards, a robber move before the last discard, and a seat discarding twice (seven); and one mutation each for trade and development. These failures are deliberate controls, not findings against the restored product. Mutation success establishes sensitivity to these changes, not complete mutation coverage.

To verify cancellation safety on a POSIX system, run `node .agents/skills/verify-session-formal/scripts/test-cancellation.mjs`. It sends SIGINT and SIGTERM after a real mutation starts in the sandbox and checks that the engine, room, and client source files stay unchanged. `node .agents/skills/verify-session-formal/scripts/test-install-failure.mjs` checks that a failed sandbox install removes its temporary workspace.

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

Repeat with the corresponding skill’s `references/` directory and module (`Requests`, `Seven`, `Trade`, or `Development`). Review the new report before replacing the checked-in Mermaid and report. The statechart tool draws a chart only for models of at most 500 states, so keep each model's bounds within that budget; the request model is bounded to one tab for this reason. The charts hide idle/rejected inputs and steps that stay in the same visible state: repeated placements and discards, purchases, builds, the room's save, rejected commands, lost commands, and duplicate views. Counters remain visible because they swap the recipient.

To regenerate the SVGs and interactive HTML after replacing Mermaid files, install `pele@1.9.0` outside the repository and pass its module path:

```sh
npm install --prefix /tmp/settle-pele --save-exact pele@1.9.0
node .agents/skills/verify-session-formal/scripts/render.mjs /tmp/settle-pele/node_modules/pele/dist/pele.js
vp fmt --write docs/formal
```

## Scope and maintenance

The session model collapses seats and geometry and checks both 12- and 16-piece placement counts. The request model follows one tab with two sends, one reconnect, and one move by another seat. Seven uses two obligated seats and one abstract resource. Trade models one projected resource in one negotiation among three seats. Development uses two abstract turns and a small ready/new inventory. The skills document exact bounds, assumptions, code symbols, source sync commit, and exclusions.

The models do not prove legal board geometry, all resource accounting, score computation, randomness quality, revision exhaustion, rendering, or socket behavior beyond the modeled ordering. The Durable Object input gate that makes each room event atomic is assumed: unit tests cannot interleave Durable Object events, so it has no mutation control. View privacy is checked by the `viewFor` source control and its tests, not by a model. Concrete suites cover examples beyond these bounds. Victory arrows assume a qualifying own-turn action; they do not prove the score threshold. All models admit unchanged steps for idle users or rejected input, so `NoDeadlock` is not a progress guarantee. No temporal liveness property is checked.

Use `/maintain-formal-verification-skill` when covered code changes without updating these models. Advance each skill's sync commit only after reviewing correspondence, running checks and mutations, and regenerating its chart.
