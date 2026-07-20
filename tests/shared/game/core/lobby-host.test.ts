import { describe, expect, it } from "bun:test"
import { handleLobbyLeave } from "@/shared/game/core/lobby-actions"
import { resolveHostIdOnJoin, withProjectedPlayerHostFlags } from "@/shared/game/core/lobby-host"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, toPublicState } from "@/shared/game/core/state-types"
import { uid } from "../../../helpers/test-ids"

describe("resolveHostIdOnJoin", () => {
	it("should keep hostId when the joiner matches it", () => {
		// Arrange
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const emptyAfterHostLeft = { ...state, players: [] }

		// Act / Assert
		expect(resolveHostIdOnJoin(emptyAfterHostLeft, uid("host"))).toBe(uid("host"))
	})

	it("should claim host when no seated player holds hostId", () => {
		// Arrange
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const emptyAfterHostLeft = { ...state, players: [] }

		// Act / Assert
		expect(resolveHostIdOnJoin(emptyAfterHostLeft, uid("other"))).toBe(uid("other"))
	})

	it("should keep the existing host when that seat is still present", () => {
		// Arrange
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)

		// Act / Assert
		expect(resolveHostIdOnJoin(state, uid("other"))).toBe(uid("host"))
	})
})

describe("withProjectedPlayerHostFlags", () => {
	it("should mark only the hostId seat as host", () => {
		// Arrange
		const players = [
			{ userId: uid("a"), isHost: false },
			{ userId: uid("b"), isHost: true },
		]

		// Act
		const projected = withProjectedPlayerHostFlags(players, uid("a"))

		// Assert
		expect(projected).toEqual([
			{ userId: uid("a"), isHost: true },
			{ userId: uid("b"), isHost: false },
		])
	})
})

describe("toPublicState host flags", () => {
	it("should expose isHost true for the hostId seat even when authoritative flags drifted", () => {
		// Arrange — sole host left lobby (hostId retained) then rejoined with isHost: false
		const base = createInitialGameStateForTest(
			"room-1",
			"Test",
			"guest-host",
			"Guest",
			defaultRoomSettings(),
		)
		const drifted = {
			...base,
			players: [
				{
					userId: uid("guest-host"),
					displayName: "Guest",
					isHost: false,
					ready: false,
					color: "#e74c3c",
				},
			],
		}

		// Act
		const pub = toPublicState(drifted)

		// Assert
		expect(pub.hostId).toBe(uid("guest-host"))
		expect(pub.players[0]?.isHost).toBe(true)
	})
})

describe("handleLobbyLeave then reclaim", () => {
	it("should leave hostId on the departed sole host so they reclaim on rejoin", () => {
		// Arrange
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"guest-host",
			"Guest",
			defaultRoomSettings(),
		)

		// Act
		const afterLeave = handleLobbyLeave(state, uid("guest-host"))

		// Assert
		expect(afterLeave?.players).toEqual([])
		expect(afterLeave?.hostId).toBe(uid("guest-host"))
		expect(resolveHostIdOnJoin(afterLeave!, uid("guest-host"))).toBe(uid("guest-host"))
	})

	it("should transfer hostId without rewriting remaining seat isHost flags", () => {
		// Arrange
		const base = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const lobby = {
			...base,
			players: [
				...base.players,
				{
					userId: uid("p2"),
					displayName: "Player 2",
					isHost: false,
					ready: false,
					color: "#3498db",
				},
			],
		}

		// Act
		const afterLeave = handleLobbyLeave(lobby, uid("host"))

		// Assert — hostId moves; seat flags stay as stored (clients get projection via toPublicState)
		expect(afterLeave?.hostId).toBe(uid("p2"))
		expect(afterLeave?.players).toEqual([
			{
				userId: uid("p2"),
				displayName: "Player 2",
				isHost: false,
				ready: false,
				color: "#3498db",
			},
		])
		expect(toPublicState(afterLeave!).players[0]?.isHost).toBe(true)
	})
})
