import { describe, expect } from "bun:test"
import {
	withPlayerDisconnected,
	withPlayersDisconnected,
} from "@/shared/game/core/player-disconnect"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

describe("withPlayerDisconnected", () => {
	it("should append the user and log when not already disconnected", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)

		const next = withPlayerDisconnected(state, uid("host"))

		expect(next?.disconnectedUserIds).toEqual([uid("host")])
		expect(next?.actionLog.some(e => e.kind === "player_disconnected")).toBe(true)
	})

	it("should return null when already disconnected", () => {
		const state = {
			...createInitialGameStateForTest("room-1", "Test", "host", "Host", defaultRoomSettings()),
			disconnectedUserIds: [uid("host")],
		}

		expect(withPlayerDisconnected(state, uid("host"))).toBeNull()
	})
})

describe("withPlayersDisconnected", () => {
	it("should mark only new disconnects", () => {
		const base = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const state = {
			...base,
			players: [
				...base.players,
				{
					userId: uid("p2"),
					displayName: "P2",
					isHost: false,
					ready: false,
					color: "#3498db",
				},
			],
			disconnectedUserIds: [uid("host")],
		}

		const { state: next, newlyDisconnected } = withPlayersDisconnected(state, [
			uid("host"),
			uid("p2"),
		])

		expect(newlyDisconnected).toEqual([uid("p2")])
		expect(next.disconnectedUserIds).toEqual([uid("host"), uid("p2")])
	})
})
