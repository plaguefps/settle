import { describe, expect, it } from "bun:test"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { createInitialGameStateForTest, initPlayerStates, toPublicState } from "@/game/state/types"

describe("toPublicState victory points", () => {
	it("hides VP dev cards from other players", () => {
		const base = createInitialGameStateForTest(
			"room1",
			"Test",
			"p1",
			"P1",
			roomSettingsSchema.parse({}),
		)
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

		const ownerView = toPublicState(state, "p1").playerStates.find(p => p.userId === "p1")
		const otherView = toPublicState(state, "p2").playerStates.find(p => p.userId === "p1")

		expect(ownerView?.victoryPoints).toBe(4)
		expect(ownerView?.trueVictoryPoints).toBe(5)
		expect(otherView?.victoryPoints).toBe(4)
		expect(otherView?.trueVictoryPoints).toBeUndefined()
	})

	it("omits trueVictoryPoints when public and total match", () => {
		const base = createInitialGameStateForTest(
			"room1",
			"Test",
			"p1",
			"P1",
			roomSettingsSchema.parse({}),
		)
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

		const view = toPublicState(state, "p1").playerStates.find(p => p.userId === "p1")
		expect(view?.victoryPoints).toBe(2)
		expect(view?.trueVictoryPoints).toBeUndefined()
	})
})
