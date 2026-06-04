import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { describe, expect, it } from "bun:test"
import { redactActionLogForViewer } from "@/shared/game/core/game-log"

describe("redactActionLogForViewer", () => {
	const stoleEntry: GameLogEntry = {
		kind: "stole",
		source: "robber" as const,
		thiefId: "p1",
		victimId: "p2",
		resource: "lumber",
	}

	it("shows resource to thief and victim", () => {
		expect(redactActionLogForViewer([stoleEntry], "p1")).toEqual([stoleEntry])
		expect(redactActionLogForViewer([stoleEntry], "p2")).toEqual([stoleEntry])
	})

	it("hides resource from other players", () => {
		expect(redactActionLogForViewer([stoleEntry], "p3")).toEqual([
			{ kind: "stole", source: "robber", thiefId: "p1", victimId: "p2" },
		])
	})

	it("hides resource when viewer is unknown", () => {
		expect(redactActionLogForViewer([stoleEntry], null)).toEqual([
			{ kind: "stole", source: "robber", thiefId: "p1", victimId: "p2" },
		])
	})
})
