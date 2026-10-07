import { describe, expect } from "bun:test"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { boardPointForPlacement } from "@/frontend/components/board/placement-board-point"
import { EDGE_INTERSECTIONS, intersectionPositions } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"

describe("boardPointForPlacement", () => {
	it("returns the intersection position", () => {
		const positions = intersectionPositions(BOARD_HEX_SIZE)
		const expected = positions[5]!
		expect(boardPointForPlacement({ kind: "intersection", intersectionId: 5 })).toEqual(expected)
	})

	it("returns the midpoint for an edge", () => {
		const positions = intersectionPositions(BOARD_HEX_SIZE)
		const [a, b] = EDGE_INTERSECTIONS[10]!
		const pa = positions[a]!
		const pb = positions[b]!
		expect(boardPointForPlacement({ kind: "edge", edgeId: 10 })).toEqual({
			x: (pa.x + pb.x) / 2,
			y: (pa.y + pb.y) / 2,
		})
	})
})
