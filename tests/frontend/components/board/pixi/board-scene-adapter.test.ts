import { describe, expect, it } from "bun:test"
import {
	boardStateToRenderSnapshot,
	fingerprintRenderSnapshot,
	producingHexIdsForTotal,
} from "@/frontend/components/board/pixi/board-scene-adapter"
import { hexObjectId, roadObjectId } from "@/frontend/components/board/pixi/types"
import { toPublicState } from "@/shared/game/core/state-types"
import { testBoard, testGameState } from "../../../../helpers/board-fixture"

describe("board-scene-adapter", () => {
	it("maps game state to render snapshot with stable ids", () => {
		const board = testBoard(42)
		let state = testGameState(3)
		state = {
			...state,
			phase: "playing",
			board,
			roads: [{ edgeId: 5, playerId: state.players[0]!.userId }],
			buildings: [
				{
					intersectionId: 10,
					playerId: state.players[0]!.userId,
					kind: "settlement",
				},
			],
		}
		const publicState = toPublicState(state)

		const snapshot = boardStateToRenderSnapshot({
			board,
			gameState: publicState,
			selectableHexes: [3],
			highlightEdges: [5],
		})

		expect(snapshot.hexes).toHaveLength(19)
		expect(snapshot.hexes[0]?.id).toBe(hexObjectId(0))
		expect(snapshot.roads[0]?.id).toBe(roadObjectId(5))
		expect(snapshot.highlights.selectableHexIds).toEqual([3])
		expect(snapshot.highlights.highlightEdgeIds).toEqual([5])
		expect(snapshot.playerColors[state.players[0]!.userId]).toBe(state.players[0]!.color)
	})

	it("fingerprints snapshot changes when pieces move", () => {
		const board = testBoard(7)
		const state = testGameState(2)
		const publicA = toPublicState({ ...state, board, roads: [], buildings: [] })
		const publicB = toPublicState({
			...state,
			board,
			roads: [{ edgeId: 1, playerId: state.players[0]!.userId }],
			buildings: [],
		})

		const snapA = boardStateToRenderSnapshot({ board, gameState: publicA })
		const snapB = boardStateToRenderSnapshot({ board, gameState: publicB })
		expect(fingerprintRenderSnapshot(snapA)).not.toBe(fingerprintRenderSnapshot(snapB))
	})

	it("lists producing hex ids for a dice total", () => {
		const board = testBoard(99)
		const total = board.hexes.find((h, id) => h.number !== null && id !== board.robberHexId)?.number
		expect(total).toBeDefined()
		const ids = producingHexIdsForTotal(board, total!)
		expect(ids.length).toBeGreaterThan(0)
		for (const id of ids) {
			expect(board.hexes[id]?.number).toBe(total)
			expect(id).not.toBe(board.robberHexId)
		}
	})
})
