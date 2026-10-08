import { describe, expect } from "bun:test"
import {
	fingerprintPlayerColors,
	parsePlayerColorFingerprint,
	sortedUniquePlayerColors,
} from "@/frontend/components/board/player-colors"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

describe("player color fingerprint", () => {
	it("sorts and dedupes colors for stable fingerprints", () => {
		const players = [
			{ userId: uid("b"), displayName: "B", isHost: false, ready: true, color: "#00f" },
			{ userId: uid("a"), displayName: "A", isHost: true, ready: true, color: "#f00" },
			{ userId: uid("c"), displayName: "C", isHost: false, ready: true, color: "#f00" },
		]
		expect(sortedUniquePlayerColors(players)).toEqual(["#00f", "#f00"])
		expect(fingerprintPlayerColors(players)).toBe("#00f|#f00")
		expect(parsePlayerColorFingerprint("#00f|#f00")).toEqual(["#00f", "#f00"])
	})
})
