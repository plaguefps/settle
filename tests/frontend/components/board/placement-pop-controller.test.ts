import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { buildingPlacementKey, roadPlacementKey } from "@/frontend/components/board/placement-keys"
import { PlacementPopController } from "@/frontend/components/board/placement-pop-controller"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

function gameWith(
	roads: GamePublicState["roads"],
	buildings: GamePublicState["buildings"],
): GamePublicState {
	return {
		phase: "playing",
		players: [{ userId: uid("p1"), color: "#c00", name: "A", publicVp: 0 }],
		roads,
		buildings,
		currentPlayerId: uid("p1"),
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

describe("PlacementPopController", () => {
	it("animates newly placed roads and buildings", () => {
		const ctrl = new PlacementPopController()
		ctrl.syncGameState(gameWith([], []))
		ctrl.syncGameState(
			gameWith(
				[{ edgeId: 2, playerId: uid("p1") }],
				[{ intersectionId: 1, playerId: uid("p1"), kind: "settlement" }],
			),
		)
		const keys = ctrl.getAnimatingKeys()
		expect(keys.has(roadPlacementKey(2))).toBe(true)
		expect(keys.has(buildingPlacementKey("settlement", 1))).toBe(true)
	})

	it("starts placement pop above zero scale", () => {
		const ctrl = new PlacementPopController()
		ctrl.syncGameState(gameWith([], []))
		ctrl.syncGameState(gameWith([], [{ intersectionId: 3, playerId: uid("p1"), kind: "city" }]))
		expect(ctrl.getPlacementScales().get(buildingPlacementKey("city", 3))).toBe(0.12)
	})

	it("clears animations after duration elapses", () => {
		const ctrl = new PlacementPopController()
		ctrl.syncGameState(gameWith([], []))
		ctrl.syncGameState(gameWith([{ edgeId: 1, playerId: uid("p1") }], []))
		ctrl.tick(performance.now() + 400)
		expect(ctrl.hasActiveAnimations()).toBe(false)
	})
})
