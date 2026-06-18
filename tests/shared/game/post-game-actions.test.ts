import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import { createBotPlayer, isBotPlayer } from "@/shared/game/bots/bot-player"
import { applyAction } from "@/shared/game/core/apply-action"
import { handleToggleReady } from "@/shared/game/core/lobby-actions"
import { enterFinishedState, handleReturnToLobby } from "@/shared/game/core/match-lifecycle"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	createInitialGameStateForTest,
	initPlayerStates,
	toPublicState,
} from "@/shared/game/core/state-types"
import { runResult } from "../../helpers/effect"
import { asPlayerId, asUserId } from "../../helpers/test-ids"

function finishedGameState(): GameState {
	const base = createInitialGameStateForTest(
		"room-1",
		"Test",
		"host",
		"Host",
		defaultRoomSettings(),
	)
	return {
		...base,
		phase: "finished" as const,
		winnerId: asUserId("host"),
		players: [
			{ ...base.players[0]!, ready: false },
			{
				userId: asUserId("p2"),
				displayName: "Guest",
				isHost: false,
				ready: false,
				color: "#3498db",
			},
		],
		playerStates: initPlayerStates({
			...base,
			players: [
				base.players[0]!,
				{
					userId: asUserId("p2"),
					displayName: "Guest",
					isHost: false,
					ready: false,
					color: "#3498db",
				},
			],
		}).map((ps, index) => ({
			...ps,
			victoryPointCards: index,
		})),
		board: { hexes: [], ports: [], robberHexId: 0 },
		roads: [{ edgeId: 0, playerId: asPlayerId("host") }],
		buildings: [{ intersectionId: 0, playerId: asPlayerId("host"), kind: "settlement" as const }],
		actionLog: [{ kind: "turn_separator" as const }],
	}
}

describe("post-game actions", () => {
	it("reveals victory point cards in finished public state", () => {
		const publicState = toPublicState(finishedGameState())
		expect(publicState.playerStates[0]?.victoryPointCards).toBe(0)
		expect(publicState.playerStates[1]?.victoryPointCards).toBe(1)
	})

	it("auto-readies bots when a match finishes", () => {
		const base = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const bot = createBotPlayer(base.players)
		const playing: GameState = {
			...finishedGameState(),
			phase: "playing",
			winnerId: null,
			players: [base.players[0]!, bot],
		}
		const finished = enterFinishedState(playing, asUserId("host"))
		expect(finished.players.find(p => isBotPlayer(p))?.ready).toBe(true)
		expect(finished.players.find(p => !isBotPlayer(p))?.ready).toBe(false)
	})

	it("auto-starts rematch when all players ready in finished phase", () => {
		let state: GameState = finishedGameState()
		const hostReady = runResult(handleToggleReady(state, asUserId("host")))
		expect(hostReady.ok).toBe(true)
		if (!hostReady.ok) throw new Error("expected ok")
		state = hostReady.value
		expect(state.phase).toBe("finished")

		const guestReady = runResult(handleToggleReady(state, asUserId("p2")))
		expect(guestReady.ok).toBe(true)
		if (!guestReady.ok) throw new Error("expected ok")
		expect(guestReady.value.phase).toBe("setup")
		expect(guestReady.value.winnerId).toBeNull()
		expect(guestReady.value.actionLog).toEqual([])
	})

	it("auto-starts rematch when only the human must ready up", () => {
		const base = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const bot = createBotPlayer(base.players)
		let state: GameState = {
			...finishedGameState(),
			players: [base.players[0]!, bot],
			playerStates: initPlayerStates({
				...base,
				players: [base.players[0]!, bot],
			}),
		}
		state = enterFinishedState({ ...state, phase: "playing", winnerId: null }, asUserId("host"))

		const hostReady = runResult(handleToggleReady(state, asUserId("host")))
		expect(hostReady.ok).toBe(true)
		if (!hostReady.ok) throw new Error("expected ok")
		expect(hostReady.value.phase).toBe("setup")
	})

	it("returns to lobby for host only", () => {
		const state = finishedGameState()
		const guestAttempt = runResult(handleReturnToLobby(state, asUserId("p2")))
		expect(!guestAttempt.ok).toBe(true)

		const hostAttempt = runResult(handleReturnToLobby(state, asUserId("host")))
		expect(hostAttempt.ok).toBe(true)
		if (!hostAttempt.ok) throw new Error("expected ok")
		expect(hostAttempt.value.phase).toBe("lobby")
		expect(hostAttempt.value.winnerId).toBeNull()
		expect(hostAttempt.value.roads).toEqual([])
		expect(hostAttempt.value.players.every(p => !p.ready)).toBe(true)
	})

	it("does not rematch when fewer than MIN_PLAYERS remain seated", () => {
		let state: GameState = {
			...finishedGameState(),
			players: [{ ...finishedGameState().players[0]!, ready: false }],
			playerStates: initPlayerStates({
				...finishedGameState(),
				players: [{ ...finishedGameState().players[0]!, ready: false }],
			}),
		}

		const hostReady = runResult(handleToggleReady(state, asUserId("host")))
		expect(hostReady.ok).toBe(true)
		if (!hostReady.ok) throw new Error("expected ok")
		expect(hostReady.value.phase).toBe("finished")
	})

	it("wires return_to_lobby through applyAction", () => {
		const state = finishedGameState()
		const result = runResult(applyAction(state, { type: "return_to_lobby" }, asUserId("host")))
		expect(result.ok).toBe(true)
		if (!result.ok) throw new Error("expected ok")
		expect(result.value.phase).toBe("lobby")
	})
})
