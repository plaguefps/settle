import { describe, expect, it } from "bun:test"
import { handleLobbyLeave } from "@/shared/game/core/lobby-actions"
import { resolveHostIdOnJoin, withProjectedPlayerHostFlags } from "@/shared/game/core/lobby-host"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, toPublicState } from "@/shared/game/core/state-types"
import { uid } from "../../../helpers/test-ids"

describe("resolveHostIdOnJoin", () => {
	it("should keep hostId when the joiner matches it", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const emptyAfterHostLeft = { ...state, players: [] }

		expect(resolveHostIdOnJoin(emptyAfterHostLeft, uid("host"))).toBe(uid("host"))
	})

	it("should claim host when no seated player holds hostId", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const emptyAfterHostLeft = { ...state, players: [] }

		expect(resolveHostIdOnJoin(emptyAfterHostLeft, uid("other"))).toBe(uid("other"))
	})

	it("should keep the existing host when that seat is still present", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)

		expect(resolveHostIdOnJoin(state, uid("other"))).toBe(uid("host"))
	})
})

describe("withProjectedPlayerHostFlags", () => {
	it("should mark only the hostId seat as host", () => {
		const players = [
			{ userId: uid("a"), isHost: false },
			{ userId: uid("b"), isHost: true },
		]

		const projected = withProjectedPlayerHostFlags(players, uid("a"))

		expect(projected).toEqual([
			{ userId: uid("a"), isHost: true },
			{ userId: uid("b"), isHost: false },
		])
	})
})

describe("toPublicState host flags", () => {
	it("should expose isHost true for the hostId seat even when authoritative flags drifted", () => {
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

		const pub = toPublicState(drifted)

		expect(pub.hostId).toBe(uid("guest-host"))
		expect(pub.players[0]?.isHost).toBe(true)
	})
})

describe("handleLobbyLeave then reclaim", () => {
	it("should leave hostId on the departed sole host so they reclaim on rejoin", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"guest-host",
			"Guest",
			defaultRoomSettings(),
		)

		const afterLeave = handleLobbyLeave(state, uid("guest-host"))

		expect(afterLeave?.players).toEqual([])
		expect(afterLeave?.hostId).toBe(uid("guest-host"))
		expect(resolveHostIdOnJoin(afterLeave!, uid("guest-host"))).toBe(uid("guest-host"))
	})

	it("should transfer hostId and sync remaining seat isHost flags", () => {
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

		const afterLeave = handleLobbyLeave(lobby, uid("host"))

		expect(afterLeave?.hostId).toBe(uid("p2"))
		expect(afterLeave?.players).toEqual([
			{
				userId: uid("p2"),
				displayName: "Player 2",
				isHost: true,
				ready: false,
				color: "#3498db",
			},
		])
		expect(toPublicState(afterLeave!).players[0]?.isHost).toBe(true)
	})
})
