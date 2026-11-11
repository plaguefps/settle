# Base Catan roadmap

The goal is a browser version of base Catan for three or four players. These eight milestones are in implementation order.

Progress reflects the rewrite on `effect-rewrite` at commit `5e24069`, including merged PRs 191 through 195. It does not describe the older implementation on `main`. Groundwork for a later milestone does not mean that milestone is playable or complete.

## Progress at a glance

| Order | Milestone                 | Finish line                                                                                  | Current progress                                                                       |
| ----- | ------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | Initial placement         | Three or four local seats complete both rounds of legal starting placement.                  | Complete and verified.                                                                 |
| 2     | Normal turn loop          | Players roll, collect resources, build, upgrade cities, and end turns.                       | Not started. Setup state and board interaction provide the foundation.                 |
| 3     | Seven and robber          | Discards, robber movement, blocked production, and stealing work.                            | Not started. The robber is rendered on the desert.                                     |
| 4     | Trading                   | Bank, port, and player trades work through usable controls.                                  | Not started. Ports are generated and displayed.                                        |
| 5     | Complete base-game rules  | Development cards, awards, scoring, and victory complete a rules-correct local game.         | Not started.                                                                           |
| 6     | Private online games      | Friends join a private room and complete a game from separate browsers.                      | Scaffold only. Server and protocol packages have no implementation.                    |
| 7     | Reliability and usability | Games survive refreshes and reconnects, and required actions are clear on supported devices. | Setup has input safety and accessibility groundwork. Game recovery is not implemented. |
| 8     | Release polish            | Onboarding, presentation, and deployment meet the release quality bar.                       | Board artwork and rendering exist. Release work is not complete.                       |

## 1. Initial placement

### Finish line

Three or four fixed local seats place two settlements and two roads each in forward, then reverse seat order. The engine enforces the distance rule and requires each road to touch the settlement just placed. Second settlements grant their adjacent resources immediately. The interface shows ownership, supplies, resources, and a terminal setup-complete state.

### Current progress

Complete. Keyboard, mouse, and touch placement are verified. Restart preserves the board and seat count. Changing the count resets setup. New board generates the next seeded layout. Captured attempts prevent stale input from placing extra pieces or granting resources twice.

The work landed in these PRs:

- [191](https://github.com/PlagueFPS/settle/pull/191) adds the headless setup engine and rule tests.
- [192](https://github.com/PlagueFPS/settle/pull/192) shares building artwork between the gallery and board textures.
- [193](https://github.com/PlagueFPS/settle/pull/193) adds retained pieces and native board input.
- [194](https://github.com/PlagueFPS/settle/pull/194) completes the accessible setup interface.
- [195](https://github.com/PlagueFPS/settle/pull/195) adds the [control skill and feature map](../.agents/skills/verify-settle/SKILL.md).

Independent verification and final merged-code checks passed. Setup stops here. Reload starts a fresh session.

## 2. Normal turn loop

### Finish line

After setup, players can roll dice, receive production, spend resources on legal roads and settlements, upgrade settlements to cities, and end their turns. The engine enforces action timing, costs, connectivity, finite piece supplies, and resource-bank shortages. The interface shows the active player, hand, costs, available actions, and a readable action log.

### Current progress

Not started. The setup engine already models ownership, starting hands, and supplies, but it does not implement production, spending, cities, or normal turns. Initial resource grants are not a production system.

## 3. Seven and robber

### Finish line

A roll of seven collects required discards, then lets the active player move the robber and steal from an eligible opponent. The robber blocks production on its hex. The interface clearly identifies whose decision is pending and handles cases with no eligible victim or no cards to steal.

### Current progress

Not started. Board generation places the robber on the desert and the renderer displays it. No discard, movement, blocking, or stealing rules exist.

## 4. Trading

### Finish line

Players can trade with the bank at the standard rate, use ports they own at the appropriate rate, and exchange resources through player offers and responses. Offers can be declined, countered, or cancelled. Acceptance validates current resources and turn restrictions and transfers cards atomically.

### Current progress

Not started. The board has port locations and trade ratios, but no port ownership effects, resource exchanges, or trade interface.

## 5. Complete base-game rules

### Finish line

A local game includes the development deck, all card effects and timing restrictions, Longest Road, Largest Army, visible and hidden victory points, and victory at ten points on the winning player's turn. Award ties, road branches and loops, and interruptions by opposing buildings are handled correctly. Players can complete a full rules-correct base game.

### Current progress

Not started. There is no development deck, award calculation, scoring, or winner detection. The setup-complete message is a milestone endpoint, not a game victory.

## 6. Private online games

### Finish line

Friends can create a private room, join through an invite link, take guest seats, and complete a game from separate browsers. The server owns authoritative state and randomness. Per-player views protect hidden information. Saved room state, reconnect snapshots, and duplicate or stale command handling keep clients consistent.

### Current progress

Scaffold only. The repository has designated server and protocol packages and documented ownership boundaries. Local setup currently runs the engine in the browser. Rooms, sessions, network commands, and persistence are not implemented.

## 7. Reliability and usability

### Finish line

Players can refresh or reconnect without losing a match or exposing hidden information. Invalid and outdated actions cannot corrupt state. Pending decisions, errors, and recovery paths are understandable. Keyboard, touch, responsive layouts, and accessibility work across the complete game on supported browsers and devices.

### Current progress

Setup has captured-input guards, scoped renderer cleanup, persistent renderer-error feedback, keyboard focus handling, and verified narrow-screen controls. These are foundations for the complete game. Refresh currently discards local setup. There is no match recovery, disconnect policy, or whole-game accessibility verification.

## 8. Release polish

### Finish line

New players can understand how to join and play without developer help. Onboarding, rule guidance, sound, and purposeful animation support the finished game. Production deployment and monitoring are verified. Final browser and device checks confirm the release works outside the development environment.

### Current progress

The game has terrain and building artwork, a rendered board and gallery, and tile-highlight animation infrastructure. It has no completed onboarding, sound experience, or verified production deployment. The existing production bundle-size warning remains.

## Scope beyond these milestones

Bots, public matchmaking, rankings, profiles, spectators, chat, advanced replays, expansions, and house rules remain deferred. They are not requirements for the first complete private online base game.
