import { describe, expect, it } from "bun:test"
import { chooseSetupAction } from "@/shared/game/bots/setup-strategy"
import { getCurrentSetupPlayerUserId } from "@/shared/game/building/setup-actions"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { runResult } from "../../../helpers/effect"
import { asUserId } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("chooseSetupAction road placement", () => {
	it("returns a road action when settlement is pending", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const added = runResult(applyAction(state, { type: "add_bot" }, asUserId("host")))
		expect(added.ok).toBe(true)
		if (!added.ok) return
		state = {
			...added.value,
			players: added.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = runResult(applyAction(state, { type: "start_game" }, asUserId("host")))
		expect(started.ok).toBe(true)
		if (!started.ok) return
		state = started.value

		const botId = getCurrentSetupPlayerUserId(state)
		expect(botId).toBeTruthy()
		if (!botId?.startsWith("bot:")) return

		const settlement = chooseSetupAction(state, botId)
		expect(settlement?.type).toBe("setup_build_settlement")
		if (!settlement || settlement.type !== "setup_build_settlement") return

		const afterSettlement = runResult(applyAction(state, settlement, botId))
		expect(afterSettlement.ok).toBe(true)
		if (!afterSettlement.ok) return
		state = afterSettlement.value
		expect(state.setupPendingIntersection).not.toBeNull()

		const road = chooseSetupAction(state, botId)
		expect(road?.type).toBe("setup_build_road")
		if (road?.type === "setup_build_road") {
			const afterRoad = runResult(applyAction(state, road, botId))
			expect(afterRoad.ok).toBe(true)
		}

		const pending = state.setupPendingIntersection!
		const adjacent = INTERSECTION_EDGES[pending] ?? []
		expect(adjacent.length).toBeGreaterThan(0)
	})
})
