import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { assertBotViewIntegrity, buildBotView } from "@/shared/game/bots/bot-view"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { initPlayerStates } from "@/shared/game/core/state-types"
import { DEV_CARD_DECK } from "@/shared/game/types"
import { runResult } from "../../../helpers/effect"
import { asDevCardId, asUserId } from "../../../helpers/test-ids"

function stateWithSecrets(): GameState {
	let state = createInitialGameStateForTest("room-1", "Test", "human-1", "Human", {
		victoryPoints: 10,
		turnTimerSeconds: 60,
	})
	state = {
		...state,
		players: [
			{
				userId: asUserId("human-1"),
				displayName: "Human",
				isHost: true,
				ready: true,
				color: "#e74c3c",
			},
			{
				userId: asUserId("bot:cpu-1"),
				displayName: "Bot 1",
				isHost: false,
				ready: true,
				color: "#3498db",
				isBot: true,
			},
		],
		phase: "playing",
		playerStates: initPlayerStates({
			...state,
			players: [
				{
					userId: asUserId("human-1"),
					displayName: "Human",
					isHost: true,
					ready: true,
					color: "#e74c3c",
				},
				{
					userId: asUserId("bot:cpu-1"),
					displayName: "Bot 1",
					isHost: false,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
			],
		}).map((p, i) => {
			if (i === 0) {
				return {
					...p,
					hand: { lumber: 5, brick: 0, wool: 0, grain: 0, ore: 0 },
					devCards: [
						{ id: asDevCardId("secret"), type: "victory_point" as const, playable: false },
					],
					victoryPointCards: 2,
				}
			}
			return {
				...p,
				hand: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 1 },
				devCards: [{ id: asDevCardId("bot-card"), type: "knight" as const, playable: true }],
			}
		}),
	}
	const board = runResult(generateBoard(42))
	if (board.ok) {
		state = { ...state, board: board.value }
	}
	state = {
		...state,
		devDeck: [...DEV_CARD_DECK],
		currentPlayerIndex: 1,
		hasRolled: true,
	}
	return state
}

describe("buildBotView", () => {
	it("does not expose opponent hand or dev card types", () => {
		const state = stateWithSecrets()
		const view = buildBotView(state, asUserId("bot:cpu-1"))
		expect(view).not.toBeNull()
		assertBotViewIntegrity(view!, state, asUserId("bot:cpu-1"))

		const human = view!.public.playerStates.find(p => p.userId === "human-1")
		expect(human?.resourceCount).toBe(5)
		expect(human?.victoryPoints).toBeLessThan(12)
		expect(human).not.toHaveProperty("trueVictoryPoints")
		expect(human).not.toHaveProperty("hand")
		expect(view!.private.totalVictoryPoints).toBeGreaterThanOrEqual(
			view!.public.playerStates.find(p => p.userId === "bot:cpu-1")!.victoryPoints,
		)

		const bot = view!.public.playerStates.find(p => p.userId === "bot:cpu-1")
		expect(bot).toBeDefined()
		expect(view!.private.devCards[0]?.type).toBe("knight")
		expect(view!.private.hand.lumber).toBe(1)
	})
})
