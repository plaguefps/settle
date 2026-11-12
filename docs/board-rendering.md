# Board rendering and generation

The shared game model owns integer geometry and seeded setup. The browser projects that geometry into board coordinates. Rendering never creates a second adjacency graph.

## Rendering choice

PixiJS owns board rendering. Foldkit owns the application Model, controls, and gallery. A typed custom element passes a board projection to a scoped renderer value. The concrete adapter owns the Pixi application, textures, canvas, and resize observer. Its public operations accept game data and expose no Pixi types.

The board and gallery share the Woodland atlas artwork. Terrain uses centered, radius-58 hex coordinates. The browser decodes the authored SVG into reusable terrain textures, preserving fractional coordinates and hex clipping. Each board hex has its own sprite. Number discs, ports, the robber, and topology remain separate scene objects. The gallery retains SVG.

Pixi was selected for planned piece-placement effects, resource flights, and tile highlights. This is an architectural choice, with no measured performance claim. The current preview renders on board changes and resize, with no idle animation loop. Game rules and resource ownership do not depend on animation completion.

Ritmo and ECS are deferred. The headless engine owns setup, normal turns, production, construction, and projections. Saved state is future work.

## Exact topology

Pointy hexes use axial coordinates satisfying `max(abs(q), abs(r), abs(q + r)) <= 2`. Integer centers are `(2q + r, 3r)`. Corner offsets are `(0,-2)`, `(1,-1)`, `(1,1)`, `(0,2)`, `(-1,1)`, and `(-1,-1)`.

Intern corners by their integer pair and edges by their unordered endpoint pair. The result has 19 hexes, 54 shared vertices, 72 shared edges, and 30 coastal edges. Only the browser applies the projection `x = sqrt(3) / 2 * radius * X`, `y = radius / 2 * Y`.

## Physical sea frames

The publisher's sixth-edition component illustration on page 3 is the source for the frame catalogue. Each frame covers five consecutive coastal edges. In clockwise coastline order, the printed ports are:

| Printed frame | Edge offsets, starting at zero |
| ------------- | ------------------------------ |
| 1             | Generic at 0, wool at 3        |
| 2             | Generic at 2                   |
| 3             | Generic at 0, brick at 3       |
| 4             | Lumber at 2                    |
| 5             | Generic at 0, grain at 3       |
| 6             | Ore at 2                       |

The component illustration traverses each piece with water on the right. Clockwise island traversal has water on the left, so its edge order is reversed. The six frame definitions are shuffled as whole pieces. Ports remain attached to their printed frame and to an actual coastal edge's two vertices.

## Foldkit version

The preview uses the installed stable release and its matching source examples. Release 0.170.0 uses `Runtime.makeApplication`. Some repository skill examples describe a later Block API and point to paths absent in this release. Installed declarations take precedence. A source checkout pinned to tag `foldkit@0.170.0`, commit `a471adb24d750ab9e8d8312edad53ff6f26d961b`, was inspected during implementation.

## Replaying generation

Layout version `base-2025-v2` uses Effect 4.1.2, pinned in game-model. `Random.shuffle` runs under `Random.withSeed` with independent `${seed}:terrain` and `${seed}:frames` scopes. Starting-corner selection uses `${seed}:rotation` and `Random.choice`. An explicit rotation overrides only that selection.

The same seed and rotation reproduce the same layout regardless of ambient randomness or previous calls. The snapshot and replay tests guard the algorithm. An Effect upgrade that changes random output requires a new layout version and an intentional fixture update. The earlier unmerged `base-2025-v1` layouts used the removed custom generator and produce different boards.

`createBaseBoard` is a lazy `Effect.fn`. It decodes input and yields topology, terrain, and frame generation when executed. Its optional encoded rotation becomes an `Option` through `Schema.OptionFromOptionalKey`. Internal lookups remain Options and impossible graph failures become Effect defects. Invalid input remains a typed Schema error for the caller to handle.

The adapter retains hex and port containers by domain ID and moves one robber sprite from the mandatory Pieces.robber projection on every presentation. Setup supplies Board.robber explicitly; play supplies GameView.robber. The generated Board remains unchanged when the live position changes. Schema-derived structural equality preserves static artwork across cloned projections. Topology visibility alone changes visibility. Connection scopes own initialization, observer and scene cleanup. Non-cancellable Pixi initialization finishes under acquisition ownership before interruption releases it. Scene destruction precedes texture release.

## Retained presentation requests

`BoardProjection.animations` is one batch `{ generation, requests }`. Each request is `{ id: AnimationId, kind: "HighlightTiles", hexes: ReadonlyArray<HexId> }`. Allocate a distinct ID for each occurrence and keep its content immutable. Retain requests in Foldkit Model until `animation-finished` acknowledges their generation and ID. The preview supplies an empty batch. Regeneration increments generation and clears requests atomically, including when the seed stays the same.

The element coalesces projections, so each new snapshot must include every unacknowledged request. Active and completed retained IDs deduplicate within a connection. Removing a request cancels it and prunes its completion tombstone. Generation replacement cancels all old effects. Natural completion, no remaining targets and reduced motion acknowledge terminally. Cancellation never acknowledges. Completion is a presentation fact and must not advance game rules.

Unmount cancels local work without acknowledgement. A remount replays retained requests until the owner acknowledges them. Route or game ownership must clear obsolete batches or change generation. Native completion dispatch runs in a microtask and checks connection identity, latest generation and retained membership before delivery. This prevents reentrant Foldkit updates and stale callbacks from disconnected renderers.

Highlights last 900 milliseconds and own separate overlays. A private scheduler requests one frame only while work is active, uses elapsed time after hidden tabs resume, and settles immediately when reduced motion becomes enabled. Persistent base transforms remain separate from transient artwork. Add concrete request variants with their first caller and domain projection. Hand layout, resource-flight destinations, coordinate APIs and generic tween configuration remain deferred.

## Browser verification

The test-only Vite entry `apps/web/test/board.html` uses real SVG decoding and Pixi WebGL. It checks retained delivery during initialization, reconnect replay, generation replacement, resize, highlight pixels, terminal render failure and late initialization cleanup. It exposes no production controls or global handles. Headless tests exercise real Pixi objects and deterministic frame scheduling.

Start `vpr @settle/web#dev --port 5183`, then run `node apps/web/test/verify.mjs` with Playwright available. `PLAYWRIGHT_MODULE` can name an existing absolute Playwright installation and `CHROMIUM_PATH` can select its Chromium executable. `BOARD_TEST_ORIGIN` defaults to `http://127.0.0.1:5183`. The runner also checks the normal preview controls. Test entries are excluded from the production build by the normal Vite entry graph.

## Building artwork coordinates

`pieceSvg({ kind, color })` shares the gallery's building geometry through
`pieceArtwork` and the existing `Artwork` adapters. It supplies the body fill
explicitly. The gallery keeps inheriting `currentColor`.

Texture SVGs use the gallery viewbox `-40 -46 92 76`, at 184 by 152 pixels.
This leaves room around the 1.5-unit outlines, including the city roof.
The artwork origin maps to normalized texture anchor `(40/92, 46/76)`.
The road extends from x=-27 to 29 and y=-5 to 9 before its stroke, so its
bounding-box center is `(1, 2)`, not the artwork origin. An adapter centering
that footprint on an edge uses anchor `(41/92, 48/76)` before rotation.
These coordinates place artwork. The engine determines legal placement.

## Native initial placement

Foldkit owns one `Session` containing either `Setup` or `Game` and derives minimal complete pieces for each board projection. The scene reconciles roads and buildings by edge and vertex ID, including removals on same-board reset. Skipped projections cannot lose occupancy. Semantic seat colors map once to the gallery palette, and each connection acquires scoped road, settlement, and city textures for all four colors.

Legal targets use generous Pixi hit areas under the same transformed root as the board. Pointerdown captures the full presented `BoardAttempt`. Pointerup on that target delivers the captured value. A changed stage, revision, build kind, generation, geometry, resize, pointer cancellation, or disconnect cancels the gesture. Structurally equal clones retain targets. The element delivers attempts in a microtask gated by connection identity and never replaces their tokens. The engine remains the final authority for stale input.

The current application defaults to three seats and provides a placement status label. Accessible controls show placement or turn status, seat selection, hands, bank, supplies, and ownership. The deterministic browser fixture covers native three- and four-seat sequences, device scale 2, resize, coalesced reset during a gesture, disconnect suppression, and reconnect. Evidence is written under `/tmp/settle-board-input-evidence` by the verifier.

`board-textures.ts` owns SVG decoding, Pixi texture creation, and scoped source
release for terrain, robber, and pieces. The isolated `test/pieces.html` fixture
uses the same piece acquisition as the renderer. It renders all twelve textures
through WebGL, checks explicit seat fills and full outlines against padded SVG
artwork, and checks texture and source destruction on scope closure after success,
SVG decode failure, and initialization failure. The normal-purchase fixture uses a validated Game and engine attempts to prove native city purchase separately from public random play.

## Session and normal pieces

`BoardProjection.pieces` carries complete roads, buildings with settlement or city kind, generation, seat colors, and typed captured targets. It contains no hands or GameView. The adapter projects model topology without another adjacency graph. Targets carry distinct setup and build envelopes.

Roads retain identity by edge. Buildings retain identity by vertex. A city replaces the existing sprite texture, anchor, and scale. Cloned or skipped snapshots converge directly. Generation changes remove old pieces. Changed attempts, geometry, resize, or reconnect cancel pointer gestures. Equal cloned targets preserve a valid gesture. Animation acknowledgements only remove presentation requests.

The Session owns Setup or Game. Board generation reserves a generation before its command runs, empties targets, and accepts only matching pending results. Dice requests preserve captured identities. No renderer acknowledgement advances rules.

Robber movement uses tagged `robber` BoardAttempt envelopes carrying engine MoveRobberAttempts. DOM options and native H markers share those captured values. Hex markers use the board integer centers `(2q+r, 3r)`. Revision, generation, target, geometry, resize and reconnect changes cancel captured gestures. Every projection includes the live robber position, so coalescing can skip intermediate moves without retaining a stale sprite.

## Development-card targets

The free-road board envelope contains the complete engine `FreeRoadAttempt`, including its captured token and edge. DOM options and Pixi markers deliver this envelope unchanged. `targetOf` adapts it to road geometry only. A changed target projection cancels pending pointer gestures. Equal cloned projections retain markers; a skipped intermediate presentation reconstructs the latest targets. Free-road input remains available while the private hand is concealed.

The labeled `/test/development.html` entry runs real application controls on deterministic full-card fixtures. Query `card` selects knight, road-building, year-of-plenty, monopoly, victory-point, winning-vp, winning-knight, winning-road, scarce-plenty, empty-plenty, last-road, or no-roads. `timing=after` selects after-roll fixtures. These entries are excluded from the production build and are not natural-game evidence.
