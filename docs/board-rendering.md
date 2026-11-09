# Board rendering and generation

The shared game model owns integer geometry and seeded setup. The browser projects that geometry into SVG coordinates. Rendering never creates a second adjacency graph.

## Rendering choice

Use the existing WebP terrain images inside an SVG scene, with vector number discs, ports, and player pieces. The six terrain assets already contain detailed art. SVG keeps the board in one coordinate system and integrates with Foldkit's declarative view.

Fully vector terrain would require new art and could add many paths. Canvas remains an option if future animation or scene complexity warrants it. This choice is architectural, not a measured claim that SVG outperforms every canvas implementation.

Two independent design candidates agreed on the hybrid approach. The exact integer graph proposal was selected over floating-point corner deduplication. The renderer has no idle animation loop.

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
