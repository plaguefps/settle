# Board rendering and generation

The shared game model owns integer geometry and seeded setup. The browser projects that geometry into SVG coordinates. Rendering never creates a second adjacency graph.

## Rendering choice

The board and gallery use the shared Woodland atlas renderer in `apps/web/src/terrain.ts`. All six terrain types are native SVG paths and ellipses. Each tile uses centered, radius-58 hex coordinates and a unique clip path. The board translates tiles to projected hex centers. The gallery wraps the same artwork in its own SVG viewBox.

Scenery placement is deterministic and independent of board generation. Named ground, contour, scenery, and rim groups allow future animation to target the artwork. Number discs, ports, and player pieces also use SVG. The renderer has no idle animation loop.

Canvas remains an option if future animation or scene complexity warrants it. This choice is architectural. No benchmark establishes a performance improvement over the former WebP terrain or a canvas implementation.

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
