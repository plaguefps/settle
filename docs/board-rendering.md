# Board rendering and generation

The shared game model owns integer geometry and seeded setup. The browser projects that geometry into board coordinates. Rendering never creates a second adjacency graph.

## Rendering choice

Effect UI owns the application Model, controls, and board rendering. `svgBoard` (`apps/web/src/canvas/svg-board.ts`) renders the board directly as pure vector SVG inside the Effect UI view tree. The places a player may click are DOM buttons over the board (`apps/web/src/components/board-targets.ts`), which Effect UI renders in the same 720 by 660 coordinate space.

The board uses the Woodland atlas artwork. Terrain uses centered, radius-58 hex coordinates. Shared `<defs>` hold the hex clip path, the six terrain symbols, all twelve seat piece symbols, and the robber symbol, memoized with `h.lazy`. The static sea frame, 19 hexes with number discs, and 9 ports render in a second `h.lazy` layer keyed by the `Board` reference.

Roads, buildings, and the robber reconcile directly from the `Pieces` projection on every view update, with no idle animation loop and no separate canvas lifecycle.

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

## Replaying generation

Layout version `base-2025-v2` uses Effect 4.1.2, pinned in game-model. `Random.shuffle` runs under `Random.withSeed` with independent `${seed}:terrain` and `${seed}:frames` scopes. Starting-corner selection uses `${seed}:rotation` and `Random.choice`. An explicit rotation overrides only that selection.

The same seed and rotation reproduce the same layout regardless of ambient randomness or previous calls. The snapshot and replay tests guard the algorithm. An Effect upgrade that changes random output requires a new layout version and an intentional fixture update. The earlier unmerged `base-2025-v1` layouts used the removed custom generator and produce different boards.

`createBaseBoard` is a lazy `Effect.fn`. It decodes input and yields topology, terrain, and frame generation when executed. Its optional encoded rotation becomes an `Option` through `Schema.OptionFromOptionalKey`. Internal lookups remain Options and impossible graph failures become Effect defects. Invalid input remains a typed Schema error for the caller to handle.

The SVG renderer memoizes the static terrain and ports layer by the `Board` reference and places the robber `<use>` from the mandatory `Pieces.robber` projection on every render. Setup supplies `Board.robber` explicitly; play supplies `GameView.robber`. The generated `Board` remains unchanged when the live robber position changes.

## Verification

`apps/web/src/canvas/svg-board.test.ts` runs in `vpr test` via Effect UI `HtmlScene` and verifies all 19 hexes, 18 number discs, 9 ports, road placement, y-sorted buildings, robber placement and omission, and the accessible image label.

End-to-end browser verification runs through `apps/web/test/verify-rooms.mjs` against `vpr dev` with Playwright. `PLAYWRIGHT_MODULE` can name an existing absolute Playwright installation and `CHROMIUM_PATH` can select its Chromium executable. `BOARD_TEST_ORIGIN` must be the `url` that `vpr dev` printed.

## Building artwork coordinates

`pieceArtwork({ kind, color })` builds the building geometry through the shared `Artwork` AST adapters (`apps/web/src/canvas/terrain-art.ts` and `apps/web/src/canvas/piece-art.ts`). It supplies the body fill explicitly.

Each piece symbol is rendered once into the SVG `<defs>` and instanced via `<use>` at its board coordinate. The road extends from x=-27 to 29 and y=-5 to 9 before its stroke, so its bounding-box center is `(1, 2)`, not the artwork origin; `svgBoard` applies `translate(-1 -2)` before rotation and scaling so each road centers on its edge. These coordinates place artwork. The engine determines legal placement.

## Places to click

`components/board-targets.ts` draws one real `button` over the board for each legal place, and only while the player may use it: always in setup, for free roads and for the robber, and in a normal turn only for the piece the player chose (`buildKind` in the app Model). `targetsOf` in `app/screen.ts` is the one answer to which those are. Each button holds the complete engine attempt of the view it was drawn for, in a `BoardAttempt` envelope that says which kind of attempt it is. A click sends that value unchanged, and the engine stays the final authority on a stale one. While a sent action awaits the room there are no places at all.

A place is found by its engine id, as `id="target-<id>"`, and named by the terrain beside it, such as `Settlement: forest 8, hills 5`. No player reads an id.

The buttons are positioned in percentages of the board's 720 by 660 unit space, with the projection the renderer uses, so they follow every resize without measuring. The SVG keeps that aspect ratio (`viewBox="-360 -330 720 660"` and `aspect-board`). Neighbouring vertices are 58 units apart and a vertex button is 56 wide, so vertices never overlap. A road button is a hexagon with its points on the edge's two ends, so roads that meet share no area.

A newer view, a second press of the piece, or Escape hides the places. Focus moves to their group when the player chooses a piece or must place something, and Tab goes through them.

## Pieces

The app Model holds the latest view the room sent its seat and derives minimal complete `Pieces` (`apps/web/src/canvas/board-renderer.ts`) for each render. Semantic seat colors map once to the piece palette (`pieceColors` in `canvas/art.ts`), which the seat cards and stock panel share. `svgBoard` defines all twelve road, settlement, and city symbols once in `<defs>` and reconciles road and building `<use>` elements by edge and vertex ID, sorting buildings by y-coordinate for overlap order.

## Session and normal pieces

`Pieces` carries complete roads, buildings with settlement or city kind, generation, seat colors, and the robber's hex. It contains no hands, targets or GameView. The renderer projects model topology without another adjacency graph.

Roads retain identity by edge key. Buildings retain identity by vertex and kind key, so upgrading a settlement to a city replaces the `<use>` href and scale directly. The room owns Setup or Game and every random draw. Every view includes the live robber position.
