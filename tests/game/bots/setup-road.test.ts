import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { chooseSetupAction } from "@/game/bots/setup-strategy"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyAction } from "@/game/state/apply-action"
import { getCurrentSetupPlayerUserId } from "@/game/state/setup-actions"
import { createInitialGameStateForTest } from "@/game/state/types"
import { INTERSECTION_EDGES } from "@/game/topology/hexes"

const settings = roomSettingsSchema.parse({})

describe("chooseSetupAction road placement", () => {
	it("returns a road action when settlement is pending", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const added = applyAction(state, { type: "add_bot" }, "host")
		expect(Result.isOk(added)).toBe(true)
		if (Result.isError(added)) return
		state = {
			...added.value,
			players: added.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = applyAction(state, { type: "start_game" }, "host")
		expect(Result.isOk(started)).toBe(true)
		if (Result.isError(started)) return
		state = started.value

		const botId = getCurrentSetupPlayerUserId(state)
		expect(botId).toBeTruthy()
		if (!botId?.startsWith("bot:")) return

		const settlement = chooseSetupAction(state, botId)
		expect(settlement?.type).toBe("setup_build_settlement")
		if (!settlement || settlement.type !== "setup_build_settlement") return

		const afterSettlement = applyAction(state, settlement, botId)
		expect(Result.isOk(afterSettlement)).toBe(true)
		if (Result.isError(afterSettlement)) return
		state = afterSettlement.value
		expect(state.setupPendingIntersection).not.toBeNull()

		const road = chooseSetupAction(state, botId)
		expect(road?.type).toBe("setup_build_road")
		if (road?.type === "setup_build_road") {
			const afterRoad = applyAction(state, road, botId)
			expect(Result.isOk(afterRoad)).toBe(true)
		}

		const pending = state.setupPendingIntersection!
		const adjacent = INTERSECTION_EDGES[pending] ?? []
		expect(adjacent.length).toBeGreaterThan(0)
	})
})
