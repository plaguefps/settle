import type { BoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import { boardStaticContentKey } from "@/frontend/components/board/board-static-cache"
import { buildingPlacementKey } from "@/frontend/components/board/placement-keys"

function minimalBoard(robberHexId = 0): BoardSnapshot {
	return {
		hexes: [{ terrain: "forest", number: 8 }],
		ports: [],
		robberHexId,
	} satisfies BoardSnapshot
}

function minimalGameState(
	overrides: Partial<{
		roads: GamePublicState["roads"]
		buildings: GamePublicState["buildings"]
		players: GamePublicState["players"]
	}> = {},
): GamePublicState {
	return {
		phase: "playing",
		players: overrides.players ?? [{ userId: "p1", color: "#c00", name: "A", publicVp: 0 }],
		roads: overrides.roads ?? [],
		buildings: overrides.buildings ?? [],
		currentPlayerId: "p1",
		setupRound: null,
		setupStep: null,
		lastDice: null,
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
		winnerId: null,
		pendingDiscard: [],
		pendingRobberMove: false,
		devCardPlayedThisTurn: false,
		bankStock: { lumber: 19, brick: 19, wool: 19, grain: 19, ore: 19 },
		activeTradeOffers: [],
		board: null,
	} as unknown as GamePublicState
}

describe("boardStaticContentKey", () => {
	it("changes when a settlement is upgraded to a city at the same intersection", () => {
		const board = minimalBoard()
		const base = {
			board,
			highlightIntersections: [] as number[],
			highlightEdges: [] as number[],
			assetsReady: 1,
		}
		const settlement = minimalGameState({
			buildings: [{ intersectionId: 3, playerId: "p1", kind: "settlement" }],
		})
		const city = minimalGameState({
			buildings: [{ intersectionId: 3, playerId: "p1", kind: "city" }],
		})
		const keySettlement = boardStaticContentKey({ ...base, gameState: settlement })
		const keyCity = boardStaticContentKey({ ...base, gameState: city })
		expect(keyCity).not.toBe(keySettlement)
		expect(keySettlement).toContain(buildingPlacementKey("settlement", 3))
		expect(keyCity).toContain(buildingPlacementKey("city", 3))
	})

	it("changes when a road moves to a different edge with the same road count", () => {
		const board = minimalBoard()
		const base = {
			board,
			highlightIntersections: [],
			highlightEdges: [],
			assetsReady: 1,
		}
		const roadA = minimalGameState({ roads: [{ edgeId: 1, playerId: "p1" }] })
		const roadB = minimalGameState({ roads: [{ edgeId: 9, playerId: "p1" }] })
		expect(boardStaticContentKey({ ...base, gameState: roadB })).not.toBe(
			boardStaticContentKey({ ...base, gameState: roadA }),
		)
	})

	it("changes when board terrain layout changes", () => {
		const gs = minimalGameState()
		const boardA = minimalBoard(0)
		const boardB: BoardSnapshot = {
			...boardA,
			hexes: [{ terrain: "pasture", number: 6 }],
		}
		expect(
			boardStaticContentKey({
				board: boardB,
				gameState: gs,
				highlightIntersections: [],
				highlightEdges: [],
				assetsReady: 1,
			}),
		).not.toBe(
			boardStaticContentKey({
				board: boardA,
				gameState: gs,
				highlightIntersections: [],
				highlightEdges: [],
				assetsReady: 1,
			}),
		)
	})
})
