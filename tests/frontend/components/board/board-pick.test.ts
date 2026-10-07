import { describe, expect } from "bun:test"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { pickPlacementTarget } from "@/frontend/components/board/board-pick"
import { EDGE_INTERSECTIONS, intersectionPositions } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"

describe("pickPlacementTarget", () => {
	const positions = intersectionPositions(BOARD_HEX_SIZE)

	it("prefers an intersection over adjacent road edges at the shared vertex", () => {
		const intersectionId = 42
		const pos = positions[intersectionId]!
		const adjacentEdges = (EDGE_INTERSECTIONS as number[][])
			.map((ends, edgeId) => (ends?.includes(intersectionId) ? edgeId : -1))
			.filter(edgeId => edgeId >= 0)

		expect(adjacentEdges.length).toBeGreaterThanOrEqual(2)

		const pick = pickPlacementTarget(
			pos.x,
			pos.y,
			BOARD_HEX_SIZE,
			positions,
			undefined,
			adjacentEdges,
			[intersectionId],
		)

		expect(pick).toEqual({ kind: "intersection", id: intersectionId })
	})

	it("picks a road along the trimmed middle of an edge", () => {
		const edgeId = 10
		const [a, b] = EDGE_INTERSECTIONS[edgeId]!
		const pa = positions[a]!
		const pb = positions[b]!
		const mx = (pa.x + pb.x) / 2
		const my = (pa.y + pb.y) / 2

		const pick = pickPlacementTarget(
			mx,
			my,
			BOARD_HEX_SIZE,
			positions,
			undefined,
			[edgeId],
			undefined,
		)

		expect(pick).toEqual({ kind: "edge", id: edgeId })
	})

	it("does not pick a road when clicking near the intersection cap of an edge", () => {
		const edgeId = 10
		const [a, b] = EDGE_INTERSECTIONS[edgeId]!
		const pa = positions[a]!
		const pb = positions[b]!
		const nearA = {
			x: pa.x + (pb.x - pa.x) * 0.05,
			y: pa.y + (pb.y - pa.y) * 0.05,
		}

		const pick = pickPlacementTarget(
			nearA.x,
			nearA.y,
			BOARD_HEX_SIZE,
			positions,
			undefined,
			[edgeId],
			undefined,
		)

		expect(pick).toBeNull()
	})
})
