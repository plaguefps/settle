import { Result } from "better-result"
import { invalidActionError, type InvalidActionError } from "@/errors/game"
import {
	type InvalidSettingsError,
	minPlayersError,
	type MinPlayersError,
	NotHostError,
	NotReadyError,
} from "@/errors/lobby"
import { generateBoard } from "../board/generate"
import { canAddBot, createBotPlayer, isBotPlayer } from "../bots/bot-player"
import { DEV_CARD_DECK, MIN_PLAYERS } from "../types"
import { parseRoomSettings } from "./room-settings"
import { initPlayerStates, type GameState } from "./types"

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

/** Applies the `toggle ready` action to game state. */
export function handleToggleReady(
	state: GameState,
	playerId: string,
): Result<GameState, InvalidActionError> {
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({
				action: "toggle_ready",
				reason: "Not in lobby",
				phase: state.phase,
			}),
		)
	}
	return Result.ok({
		...state,
		players: state.players.map(p => (p.userId === playerId ? { ...p, ready: !p.ready } : p)),
	})
}

/** Applies the `set visibility` action to game state. */
export function handleSetVisibility(
	state: GameState,
	playerId: string,
	isPublic: boolean,
): Result<GameState, NotHostError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can change visibility" }))
	}
	return Result.ok({ ...state, isPublic })
}

/** Applies the `update settings` action to game state. */
export function handleUpdateSettings(
	state: GameState,
	playerId: string,
	settings: Partial<GameState["settings"]>,
): Result<GameState, NotHostError | InvalidSettingsError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can change settings" }))
	}
	const parsed = parseRoomSettings(settings, state.settings)
	if (Result.isError(parsed)) return Result.err(parsed.error)
	return Result.ok({ ...state, settings: parsed.value })
}

/** True when the user was kicked in lobby and must not rejoin via join RPC. */
export function isLobbyBanned(state: GameState, userId: string): boolean {
	return state.bannedUserIds.includes(userId)
}

function withLobbyBan(state: GameState, userId: string): string[] {
	return state.bannedUserIds.includes(userId)
		? state.bannedUserIds
		: [...state.bannedUserIds, userId]
}

/** Applies the `kick` action to game state. */
export function handleKick(
	state: GameState,
	playerId: string,
	targetId: string,
): Result<GameState, NotHostError | InvalidActionError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can kick" }))
	}
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({ action: "kick_player", reason: "Game started", phase: state.phase }),
		)
	}
	return Result.ok({
		...state,
		players: state.players.filter(p => p.userId !== targetId),
		disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== targetId),
		bannedUserIds: withLobbyBan(state, targetId),
	})
}

/** Applies the `add bot` action to game state. */
export function handleAddBot(
	state: GameState,
	playerId: string,
): Result<GameState, NotHostError | InvalidActionError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can add bots" }))
	}
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({ action: "add_bot", reason: "Not in lobby", phase: state.phase }),
		)
	}
	if (!canAddBot(state.players.length)) {
		return Result.err(
			invalidActionError({
				action: "add_bot",
				reason: "Room is full",
				phase: state.phase,
			}),
		)
	}
	return Result.ok({
		...state,
		players: [...state.players, createBotPlayer(state.players)],
	})
}

/** Applies the `remove bot` action to game state. */
export function handleRemoveBot(
	state: GameState,
	playerId: string,
	targetId: string,
): Result<GameState, NotHostError | InvalidActionError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can remove bots" }))
	}
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({ action: "remove_bot", reason: "Not in lobby", phase: state.phase }),
		)
	}
	const target = state.players.find(p => p.userId === targetId)
	if (!target || !isBotPlayer(target)) {
		return Result.err(
			invalidActionError({
				action: "remove_bot",
				reason: "Not a bot",
				phase: state.phase,
			}),
		)
	}
	return Result.ok({
		...state,
		players: state.players.filter(p => p.userId !== targetId),
		disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== targetId),
	})
}

/** Applies the `start game` action to game state. */
export function handleStartGame(
	state: GameState,
	playerId: string,
): Result<GameState, NotHostError | NotReadyError | MinPlayersError | InvalidActionError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can start" }))
	}
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({
				action: "start_game",
				reason: "Already started",
				phase: state.phase,
			}),
		)
	}
	if (state.players.length < MIN_PLAYERS) {
		return Result.err(minPlayersError(state.players.length, MIN_PLAYERS))
	}
	if (!state.players.every(p => isBotPlayer(p) || p.ready)) {
		return Result.err(new NotReadyError({ message: "All players must be ready" }))
	}

	const seed = Date.now()
	const boardResult = generateBoard(seed)
	if (Result.isError(boardResult)) {
		return Result.err(
			invalidActionError({
				action: "start_game",
				reason: boardResult.error.reason,
				phase: state.phase,
			}),
		)
	}

	const playerStates = initPlayerStates(state)
	const shuffledDeck = shuffle([...DEV_CARD_DECK], seed)
	const setupTurnOrder = shuffle(
		Array.from({ length: state.players.length }, (_, i) => i),
		seed + 1,
	)

	return Result.ok({
		...state,
		phase: "setup",
		playerStates,
		board: boardResult.value,
		setupRound: 1,
		setupStep: 0,
		setupTurnOrder,
		setupPendingIntersection: null,
		currentPlayerIndex: setupTurnOrder[0] ?? 0,
		devDeck: shuffledDeck,
		seed,
		hasRolled: false,
	})
}
