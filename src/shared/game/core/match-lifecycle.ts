import type { GameState } from "@/shared/game/protocol/state/game"
import { Effect } from "effect"
import { InvalidActionError } from "@/shared/errors/game"
import { NotHostError } from "@/shared/errors/lobby"
import { generateBoard } from "@/shared/game/board/generate"
import { isBotPlayer } from "@/shared/game/bots/bot-player"
import { withClearedMatchState } from "@/shared/game/core/match-baseline"
import { initPlayerStates } from "@/shared/game/core/state-types"
import { clearTurnTimers } from "@/shared/game/turn-timer"
import { DEV_CARD_DECK } from "@/shared/game/types"

function shuffle<T>(arr: T[], seed: number): T[] {
	const rng = () => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff
		return seed / 0x7fffffff
	}
	const copy = [...arr]
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1))
		;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
	}
	return copy
}

/** Transitions a playing match into finished phase with rematch-ready bots. */
export function enterFinishedState(state: GameState, winnerId: string): GameState {
	return {
		...clearTurnTimers({ ...state, phase: "finished", winnerId }),
		players: state.players.map(player => ({
			...player,
			ready: isBotPlayer(player),
		})),
	}
}

/** Returns the room to lobby after a finished match. */
export function returnToLobbyState(state: GameState): GameState {
	return {
		...withClearedMatchState(state),
		phase: "lobby",
		players: state.players.map(player => ({ ...player, ready: false })),
	}
}

/** Host-only return from finished phase back to the lobby. */
export function handleReturnToLobby(state: GameState, playerId: string) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can return to lobby" })
		}
		if (state.phase !== "finished") {
			return yield* new InvalidActionError({
				action: "return_to_lobby",
				reason: "Game is not finished",
				phase: state.phase,
			})
		}
		return returnToLobbyState(state)
	})
}

/** Starts setup for a new match from lobby or finished rematch. */
export function beginMatch(state: GameState, action: "start_game" | "toggle_ready") {
	return Effect.gen(function* () {
		const seed = Date.now()
		const board = yield* generateBoard(seed).pipe(
			Effect.mapError(
				error =>
					new InvalidActionError({
						action,
						reason: error.reason,
						phase: state.phase,
					}),
			),
		)
		const playerStates = initPlayerStates(state)
		const shuffledDeck = shuffle([...DEV_CARD_DECK], seed)
		const setupTurnOrder = shuffle(
			Array.from({ length: state.players.length }, (_, i) => i),
			seed + 1,
		)
		return {
			...withClearedMatchState(state),
			phase: "setup" as const,
			playerStates,
			board,
			setupRound: 1 as const,
			setupStep: 0,
			setupTurnOrder,
			setupPendingIntersection: null,
			currentPlayerIndex: setupTurnOrder[0] ?? 0,
			devDeck: shuffledDeck,
			seed,
			players: state.players.map(player => ({ ...player, ready: false })),
		}
	})
}
