# Board rendering and generation

The shared game model owns integer geometry and seeded setup. The browser projects that geometry into board coordinates. Rendering never creates a second adjacency graph.

## Rendering choice

Effect UI owns the application Model, controls, and board rendering. `svgBoard` (`apps/web/src/canvas/svg-board.ts`) renders the board as SVG inside the Effect UI view tree. The places a player may click are DOM buttons over the board (`apps/web/src/components/board/board-targets.ts`), which Effect UI renders in the same coordinate space (`boardView` in `canvas/board-geometry.ts`).

Each terrain is one vector drawing (`canvas/terrain.ts`), kept once in the board's `defs`; every tile points at it with a `use` clipped to its hex (`canvas/tiles.ts`). They use centered, radius-58 hex coordinates. The pieces are pure vector solids standing on them (`canvas/solids.ts`). The sea, the 19 hexes with their number discs, and the 9 ports render in an `h.lazy` layer keyed by the `Board` reference, so a move never redraws them. The board is a layer of its own (`will-change-transform`), so a change beside it does not paint it again, which is slow in WebKit.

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

The SVG renderer memoizes the static terrain and ports layer by the `Board` reference and places the robber from the mandatory `Pieces.robber` projection on every render. Setup supplies `Board.robber` explicitly; play supplies `GameView.robber`. The generated `Board` remains unchanged when the live robber position changes.

## Verification

`apps/web/src/canvas/svg-board.test.ts` runs in `vpr test` via Effect UI `HtmlScene` and verifies all 19 hexes, 18 number discs, 9 ports, road placement, y-sorted buildings, robber placement and omission, and the accessible image label.

End-to-end browser verification runs through `apps/web/test/verify-rooms.mjs` against `vpr dev` with Playwright. `vpr test:chromium` starts a stack and runs it in Chromium, and `vpr test:browsers` in Chromium, Firefox and WebKit. To run it on a stack of your own, `ROOM_BROWSER` names the browser. `PLAYWRIGHT_MODULE` can name an existing absolute Playwright installation and `CHROMIUM_PATH` can select its Chromium executable. `BOARD_TEST_ORIGIN` must be the `url` that `vpr dev` printed.

## Ports

A port's token stands square to the middle of its edge, so the two wooden docks from the edge's ends (`canvas/dock.ts`) are one length. A token on the lower coast stands farther out by as much as the sand's thickness hides.

## Resource pictures

Each resource has one SVG in `apps/web/src/art`, shown on its cards, in build prices and on its port's token. It has a clear ground, so `cardFace` in `components/ui/styles.ts` gives its colour. It is drawn as the tiles and pieces are: a dark outline, flat shades, and light from the left.

## Development card pictures

Each development card has one scene in `apps/web/src/art`, 80 by 100, listed in `development.ts` and drawn in the same style. It fills the whole face, and the name is written over its darkened foot, so what matters stands in the upper three quarters. Every card, of either kind and at any size, is three wide to four high (`aspect-card`).

## Building artwork coordinates

`pieceArt` in `canvas/solids.ts` draws a road, settlement or city by itself, for the tray of spare pieces and the seats. The board draws the same shapes at their board coordinates: a road between its edge's two ends, a building on its vertex. A piece's `Paint` is its color in three shades, for the lit, front and shaded faces. Every finer mark, such as a roof tile or a plank's seam, is translucent light or ink over that paint, so a new seat needs only those three colors. These shapes place artwork. The engine determines legal placement.

## Places to click

`components/board/board-targets.ts` draws one real `button` over the board for each legal place, and only while the player may use it: always in setup, for free roads and for the robber, and in a normal turn for every piece the seat can pay for. Those are marked only under the pointer (`marksOnHover`), and a click builds there at once. A finger cannot hover, so its first tap (`TappedPlace`) marks the place and shows the piece in a bubble over it, and a second tap on either builds. Once the player chooses a piece (`buildKind` in the app Model), only its places are offered, and all are marked. `targetsOf` in `app/table/screen.ts` is the one answer to which those are. Each button holds the complete engine attempt of the view it was drawn for, in a `BoardAttempt` envelope that says which kind of attempt it is. A click sends that value unchanged, and the engine stays the final authority on a stale one. While a sent action awaits the room there are no places at all.

A place is found by its engine id, as `id="target-<id>"`, and named by the terrain beside it, such as `Settlement: forest 8, hills 5`. No player reads an id.

The marks are translucent, so the board reads through them, and they pulse slowly (`animate-mark` in `style.css`). The one under the pointer or the focus fills with the seat's paint. With reduced motion they stand still.

The buttons are positioned in percentages of `boardView`, with the projection the renderer uses, so they follow every resize without measuring. The board's box keeps that aspect ratio (`board-size` in `style.css`). Neighbouring vertices are 58 units apart and a vertex button is 56 wide, so vertices never overlap. A road button is a hexagon with its points on the edge's two ends, so roads that meet share no area. Where roads and vertices are offered together, a vertex button is 40 wide and lies over the roads, which keep the middle of their edges.

A newer view, a second press of the piece, or Escape hides the marks. Tab skips the places of a piece nobody chose; the piece buttons lead to them. Focus moves to their group when the player chooses a piece or must place something, and Tab goes through them.

## Pieces

The app Model holds the latest view the room sent its seat and derives minimal complete `Pieces` (`apps/web/src/canvas/board-renderer.ts`) for each render. `svgBoard` paints each seat's pieces from its semantic color, reconciles roads and buildings by edge and vertex ID, and sorts buildings by y-coordinate for overlap order.

## Cards in the air

`flightsOf` in `app/events/flights.ts` compares two views and names each card that crosses the table, with the places it leaves and lands: tiles, hands, and the bank's piles, of which one is the development cards nobody has bought. A card the view does not name flies as `unknown` or `unknown-development`, and shows only its back. The plaques of the two awards fly the same way, between the bank and whoever holds them. The app Model holds these `flights`, and the hand, seat and bank counts leave out a card until its flight ends. `FlyCard` in `components/table/flights.ts` measures both ends, runs the flight with the Web Animations API, turns the card over where only its own player reads it, swells what the card lands on, and reports `LandedCard`. With reduced motion, or in a hidden tab, every card lands at once and without its tick. A sound in `audio/catalog.ts` has an `after`, the wait until its piece hits the board or its plaque arrives.

## Session and normal pieces

`Pieces` carries complete roads, buildings with settlement or city kind, generation, seat colors, and the robber's hex. It contains no hands, targets or GameView. The renderer projects model topology without another adjacency graph.

Roads retain identity by edge key. Buildings retain identity by vertex and kind key, so a city replaces the settlement it was built on. The app Model's `placed` lists the keys of the pieces put down while the tab watched, and only those drop onto the board (`animate-drop` in `style.css`), so a reload or a newer view never replays the others. The room owns Setup or Game and every random draw. Every view includes the live robber position.
