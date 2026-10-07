import { describe, expect } from "bun:test"
import { assertCanBeginMatch, seatsCanBeginMatch } from "@/shared/game/core/can-begin-match"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { it } from "../../alchemy-test"
import { runResult } from "../../helpers/effect"
import { uid } from "../../helpers/test-ids"

describe("can-begin-match", () => {
	it("requires at least two players and all seats ready", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		expect(seatsCanBeginMatch(state.players)).toBe(false)

		const ready = {
			...state,
			players: [{ ...state.players[0]!, ready: true }],
		}
		expect(seatsCanBeginMatch(ready.players)).toBe(false)

		const twoReady = {
			...state,
			players: [
				{ ...state.players[0]!, ready: true },
				{
					userId: uid("p2"),
					displayName: "Guest",
					isHost: false,
					ready: true,
					color: "#3498db",
				},
			],
		}
		expect(seatsCanBeginMatch(twoReady.players)).toBe(true)
	})

	it("assertCanBeginMatch returns MinPlayersError when under minimum", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const result = runResult(assertCanBeginMatch(state))
		expect(result.ok).toBe(false)
		if (result.ok) throw new Error("expected error")
		expect(result.error._tag).toBe("MinPlayersError")
	})
})
