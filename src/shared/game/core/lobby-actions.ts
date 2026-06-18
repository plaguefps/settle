import type { GameState } from "@/shared/game/protocol/state/game"
import { Effect } from "effect"
import { InvalidActionError } from "@/shared/errors/game"
import { MinPlayersError, NotHostError, NotReadyError } from "@/shared/errors/lobby"
import { canAddBot, createBotPlayer, isBotPlayer } from "@/shared/game/bots/bot-player"
import { beginMatch } from "@/shared/game/core/match-lifecycle"
import { parseRoomSettings } from "@/shared/game/core/room-settings"
import { allSeatsReady } from "@/shared/game/core/seat-ready"
import { MIN_PLAYERS } from "@/shared/game/types"

/** Applies the `toggle ready` action to game state. */
export function handleToggleReady(state: GameState, playerId: string) {
	return Effect.gen(function* () {
		if (state.phase !== "lobby" && state.phase !== "finished") {
			return yield* new InvalidActionError({
				action: "toggle_ready",
				reason: "Not in lobby or finished phase",
				phase: state.phase,
			})
		}
		const next = {
			...state,
			players: state.players.map(p => (p.userId === playerId ? { ...p, ready: !p.ready } : p)),
		}
		if (state.phase === "finished" && allSeatsReady(next.players)) {
			return yield* beginMatch(next, "toggle_ready")
		}
		return next
	})
}

/** Applies the `set visibility` action to game state. */
export function handleSetVisibility(state: GameState, playerId: string, isPublic: boolean) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can change visibility" })
		}
		return { ...state, isPublic }
	})
}

/** Applies the `update settings` action to game state. */
export function handleUpdateSettings(
	state: GameState,
	playerId: string,
	settings: Partial<GameState["settings"]>,
) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can change settings" })
		}
		const parsed = yield* parseRoomSettings(settings, state.settings)
		return { ...state, settings: parsed }
	})
}

/** True when the user was kicked in lobby and must not rejoin via join RPC. */
export function isLobbyBanned(state: GameState, userId: string): boolean {
	return state.bannedUserIds.includes(userId)
}

/**
 * Removes a player who left the lobby before the game started.
 * Returns `null` when the user is not seated or the room is no longer in lobby phase.
 */
export function handleLobbyLeave(state: GameState, userId: string): GameState | null {
	if (state.phase !== "lobby") return null
	if (!state.players.some(p => p.userId === userId)) return null

	const remaining = state.players.filter(p => p.userId !== userId)
	const wasHost = state.hostId === userId
	const nextHostId = wasHost && remaining.length > 0 ? remaining[0]!.userId : state.hostId

	return {
		...state,
		hostId: nextHostId,
		players: remaining.map(p => ({
			...p,
			isHost: wasHost && remaining.length > 0 ? p.userId === nextHostId : p.isHost,
		})),
		disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== userId),
	}
}

function withLobbyBan(state: GameState, userId: string): string[] {
	return state.bannedUserIds.includes(userId)
		? state.bannedUserIds
		: [...state.bannedUserIds, userId]
}

/** Applies the `kick` action to game state. */
export function handleKick(state: GameState, playerId: string, targetId: string) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can kick" })
		}
		if (state.phase !== "lobby") {
			return yield* new InvalidActionError({
				action: "kick_player",
				reason: "Game started",
				phase: state.phase,
			})
		}
		return {
			...state,
			players: state.players.filter(p => p.userId !== targetId),
			disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== targetId),
			bannedUserIds: withLobbyBan(state, targetId),
		}
	})
}

/** Applies the `add bot` action to game state. */
export function handleAddBot(state: GameState, playerId: string) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can add bots" })
		}
		if (state.phase !== "lobby") {
			return yield* new InvalidActionError({
				action: "add_bot",
				reason: "Not in lobby",
				phase: state.phase,
			})
		}
		if (!canAddBot(state.players.length)) {
			return yield* new InvalidActionError({
				action: "add_bot",
				reason: "Room is full",
				phase: state.phase,
			})
		}
		return {
			...state,
			players: [...state.players, createBotPlayer(state.players)],
		}
	})
}

/** Applies the `remove bot` action to game state. */
export function handleRemoveBot(state: GameState, playerId: string, targetId: string) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can remove bots" })
		}
		if (state.phase !== "lobby") {
			return yield* new InvalidActionError({
				action: "remove_bot",
				reason: "Not in lobby",
				phase: state.phase,
			})
		}
		const target = state.players.find(p => p.userId === targetId)
		if (!target || !isBotPlayer(target)) {
			return yield* new InvalidActionError({
				action: "remove_bot",
				reason: "Not a bot",
				phase: state.phase,
			})
		}
		return {
			...state,
			players: state.players.filter(p => p.userId !== targetId),
			disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== targetId),
		}
	})
}

/** Applies the `start game` action to game state. */
export function handleStartGame(state: GameState, playerId: string) {
	return Effect.gen(function* () {
		if (playerId !== state.hostId) {
			return yield* new NotHostError({ message: "Only host can start" })
		}
		if (state.phase !== "lobby") {
			return yield* new InvalidActionError({
				action: "start_game",
				reason: "Already started",
				phase: state.phase,
			})
		}
		if (state.players.length < MIN_PLAYERS) {
			return yield* new MinPlayersError({
				current: state.players.length,
				required: MIN_PLAYERS,
			})
		}
		if (!allSeatsReady(state.players)) {
			return yield* new NotReadyError({ message: "All players must be ready" })
		}

		return yield* beginMatch(state, "start_game")
	})
}
