import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { describe, expect } from "bun:test"
import {
	projectViewerActionLog,
	redactPublicActionLog,
	selectViewerActionLog,
} from "@/shared/game/core/game-log"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

describe("action log projection", () => {
	const stoleEntry: GameLogEntry = {
		kind: "stole",
		source: "robber" as const,
		thiefId: uid("p1"),
		victimId: uid("p2"),
		resource: "lumber",
	}

	it("redactPublicActionLog always hides robber steal resources", () => {
		expect(redactPublicActionLog([stoleEntry])).toEqual([
			{ kind: "stole", source: "robber", thiefId: uid("p1"), victimId: uid("p2") },
		])
	})

	it("projectViewerActionLog shows resource to thief and victim", () => {
		expect(projectViewerActionLog([stoleEntry], uid("p1"))).toEqual([stoleEntry])
		expect(projectViewerActionLog([stoleEntry], uid("p2"))).toEqual([stoleEntry])
	})

	it("projectViewerActionLog hides resource from other players", () => {
		expect(projectViewerActionLog([stoleEntry], uid("p3"))).toEqual([
			{ kind: "stole", source: "robber", thiefId: uid("p1"), victimId: uid("p2") },
		])
	})

	it("selectViewerActionLog prefers the longer log across dual channels", () => {
		const publicLog = [
			stoleEntry,
			{ kind: "turn_separator" as const },
			{ kind: "rolled" as const, userId: uid("p1"), dice: [3, 4] as [number, number] },
		]
		const privateLog = [stoleEntry]

		expect(selectViewerActionLog(publicLog, privateLog)).toEqual(publicLog)
		expect(selectViewerActionLog(publicLog, publicLog)).toEqual(publicLog)
		expect(selectViewerActionLog([], privateLog)).toEqual(privateLog)
	})
})
