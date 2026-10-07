import { describe, expect } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { chooseSetupAction } from "@/shared/game/bots/setup-strategy"
import { getCurrentSetupPlayerUserId } from "@/shared/game/building/setup-actions"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("chooseSetupAction road placement", () => {
	it("returns a road action when settlement is pending", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const added = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
		expect(added.ok).toBe(true)
		if (!added.ok) return
		state = {
			...added.value,
			players: added.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
		expect(started.ok).toBe(true)
		if (!started.ok) return
		const board = runResult(generateBoard(42))
		expect(board.ok).toBe(true)
		if (!board.ok) return
		const botIndex = started.value.playerStates.findIndex(p => p.userId.startsWith("bot:"))
		expect(botIndex).toBe(1)
		state = {
			...started.value,
			board: board.value,
			setupRound: 1,
			setupStep: 0,
			setupTurnOrder: [botIndex, 0],
			currentPlayerIndex: botIndex,
		}

		const botId = getCurrentSetupPlayerUserId(state)
		expect(botId?.startsWith("bot:")).toBe(true)
		if (!botId?.startsWith("bot:")) return

		const settlement = chooseSetupAction(state, botId)
		expect(settlement).toEqual({ type: "setup_build_settlement", intersectionId: 4 })
		if (!settlement || settlement.type !== "setup_build_settlement") return

		const afterSettlement = runResult(applyAction(state, settlement, botId))
		expect(afterSettlement.ok).toBe(true)
		if (!afterSettlement.ok) return
		state = afterSettlement.value
		expect(state.setupPendingIntersection).toBe(4)
		expect(state.buildings).toContainEqual({
			intersectionId: 4,
			playerId: botId,
			kind: "settlement",
		})
		expect(INTERSECTION_EDGES[4]).toEqual([3, 4])

		const road = chooseSetupAction(state, botId)
		expect(road).toEqual({ type: "setup_build_road", edgeId: 3 })
		if (road?.type !== "setup_build_road") return
		const afterRoad = runResult(applyAction(state, road, botId))
		expect(afterRoad.ok).toBe(true)
		if (!afterRoad.ok) return
		expect(afterRoad.value.roads).toEqual([{ edgeId: 3, playerId: botId }])
		expect(afterRoad.value.setupPendingIntersection).toBeNull()
	})
})
