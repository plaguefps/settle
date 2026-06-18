import { describe, expect, it } from "bun:test"
import {
	fingerprintPlayerColors,
	parsePlayerColorFingerprint,
	sortedUniquePlayerColors,
} from "@/frontend/components/board/player-colors"
import { asUserId } from "../../../helpers/test-ids"

describe("player color fingerprint", () => {
	it("sorts and dedupes colors for stable fingerprints", () => {
		const players = [
			{ userId: asUserId("b"), displayName: "B", isHost: false, ready: true, color: "#00f" },
			{ userId: asUserId("a"), displayName: "A", isHost: true, ready: true, color: "#f00" },
			{ userId: asUserId("c"), displayName: "C", isHost: false, ready: true, color: "#f00" },
		]
		expect(sortedUniquePlayerColors(players)).toEqual(["#00f", "#f00"])
		expect(fingerprintPlayerColors(players)).toBe("#00f|#f00")
		expect(parsePlayerColorFingerprint("#00f|#f00")).toEqual(["#00f", "#f00"])
	})
})
