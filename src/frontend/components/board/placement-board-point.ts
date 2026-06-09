import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { EDGE_INTERSECTIONS, intersectionPositions } from "@/shared/game/topology/hexes"

/** A build target on the board topology. */
export type PlacementBoardTarget =
	| { kind: "intersection"; intersectionId: number }
	| { kind: "edge"; edgeId: number }

/** Board-space coordinates for a placement target (intersection or edge midpoint). */
export function boardPointForPlacement(
	target: PlacementBoardTarget,
): { x: number; y: number } | null {
	const positions = intersectionPositions(BOARD_HEX_SIZE)

	if (target.kind === "intersection") {
		return positions[target.intersectionId] ?? null
	}

	const ends = EDGE_INTERSECTIONS[target.edgeId]
	if (!ends) return null
	const [a, b] = ends
	const pa = positions[a]
	const pb = positions[b]
	if (!pa || !pb) return null
	return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }
}
