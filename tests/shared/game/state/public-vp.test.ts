import { describe, expect, it } from "bun:test"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	createInitialGameStateForTest,
	initPlayerStates,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"

describe("toPublicState victory points", () => {
	it("hides VP dev cards from other players in public state", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const state = {
			...base,
			phase: "playing" as const,
			players: [
				{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
				{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
			],
			playerStates: initPlayerStates({
				...base,
				players: [
					{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
					{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
				],
			}).map((p, i) => (i === 0 ? { ...p, victoryPointCards: 1 } : p)),
			buildings: [
				{ intersectionId: 0, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 1, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 2, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 3, playerId: "p1", kind: "settlement" as const },
			],
		}

		const ownerPublic = toPublicState(state).playerStates.find(p => p.userId === "p1")
		const ownerPrivate = toPlayerPrivateState(state, "p1")

		expect(ownerPublic?.victoryPoints).toBe(4)
		expect(ownerPrivate?.totalVictoryPoints).toBe(5)
		expect(ownerPublic).not.toHaveProperty("trueVictoryPoints")
	})

	it("private totalVictoryPoints matches public when no hidden VP", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const state = {
			...base,
			phase: "playing" as const,
			players: [{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" }],
			playerStates: initPlayerStates({
				...base,
				players: [{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" }],
			}),
			buildings: [
				{ intersectionId: 0, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 1, playerId: "p1", kind: "settlement" as const },
			],
		}

		const publicPlayer = toPublicState(state).playerStates.find(p => p.userId === "p1")
		const privatePlayer = toPlayerPrivateState(state, "p1")

		expect(publicPlayer?.victoryPoints).toBe(2)
		expect(privatePlayer?.totalVictoryPoints).toBe(2)
	})
})
