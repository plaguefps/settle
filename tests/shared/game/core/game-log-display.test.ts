import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { describe, expect, it } from "bun:test"
import { selectAnimationActionLog, selectViewerActionLog } from "@/shared/game/core/game-log"
import { asUserId } from "../../../helpers/test-ids"

describe("selectViewerActionLog", () => {
	it("filters animation-only hex_produced entries from display log", () => {
		const log: GameLogEntry[] = [
			{ kind: "rolled", userId: asUserId("p1"), dice: [3, 4] },
			{
				kind: "hex_produced",
				hexId: 2,
				grants: [{ userId: asUserId("p1"), resource: "lumber", amount: 1 }],
			},
			{
				kind: "got_resources",
				userId: asUserId("p1"),
				resources: { lumber: 1 },
				source: "dice",
			},
		]

		const displayed = selectViewerActionLog(log)
		expect(displayed).toHaveLength(2)
		expect(displayed.some(e => e.kind === "hex_produced")).toBe(false)
		expect(displayed.some(e => e.kind === "got_resources")).toBe(true)
	})

	it("keeps hex_produced in the animation log", () => {
		const log: GameLogEntry[] = [
			{ kind: "rolled", userId: asUserId("p1"), dice: [3, 4] },
			{
				kind: "hex_produced",
				hexId: 2,
				grants: [{ userId: asUserId("p1"), resource: "lumber", amount: 1 }],
			},
		]

		const animationLog = selectAnimationActionLog(log)
		expect(animationLog).toHaveLength(2)
		expect(animationLog.some(e => e.kind === "hex_produced")).toBe(true)
	})
})
