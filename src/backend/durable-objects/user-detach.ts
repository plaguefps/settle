import type { NotifyBody } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { disconnectMembershipAction } from "@/backend/durable-objects/pending-reconnect"
import { isBotPlayer } from "@/shared/game/bots/bot-player"
import { appendLog } from "@/shared/game/core/game-log"
import { handleLobbyLeave } from "@/shared/game/core/lobby-actions"
import {
	RECONNECT_SUPERSEDED_CLOSE_CODE,
	RECONNECT_SUPERSEDED_REASON,
} from "@/shared/game/protocol/reconnect"

export type UserDetachReason = "socket-close" | "force-override"

/** Full detach reasons including kick (seat already removed by `kick_player`). */
export type DetachReason = UserDetachReason | "kick"

export type UserDetachMutation =
	| { kind: "lobby-leave"; next: GameState }
	| { kind: "soft-disconnect"; next: GameState }
	| { kind: "handoff-to-bot"; next: GameState }

export type DetachEpilogueStep =
	| { type: "notify"; body: NotifyBody }
	| { type: "closeSockets"; code: number; reason: string }
	| { type: "release" }

/** Pure detach side-effect plan; `null` means a no-op early exit. */
export type DetachPlan = {
	mutation: UserDetachMutation | null
	/** Membership / socket steps in execution order. */
	epilogue: DetachEpilogueStep[]
	runBots: boolean
}

/**
 * Lobby seat removal, in-game soft-disconnect, or force-override bot handoff.
 * Returns null when the user is already detached / not seated.
 */
export function applyUserDetachMutation(
	state: GameState,
	userId: UserId,
	reason: UserDetachReason = "socket-close",
): UserDetachMutation | null {
	if (state.phase === "lobby") {
		const next = handleLobbyLeave(state, userId)
		if (!next) return null
		return { kind: "lobby-leave", next }
	}

	if (reason === "force-override") {
		return applyForceOverrideHandoff(state, userId)
	}

	// Skip seats already handed to bot AI (force-override closes sockets afterward;
	// that socket-close must not soft-disconnect and offer pending reconnect).
	const player = state.players.find(p => p.userId === userId)
	if (player && isBotPlayer(player)) return null

	if (state.disconnectedUserIds.includes(userId)) return null
	return {
		kind: "soft-disconnect",
		next: {
			...appendLog(state, { kind: "player_disconnected", userId }),
			disconnectedUserIds: [...state.disconnectedUserIds, userId],
		},
	}
}

/**
 * Builds the detach plan for socket-close / force-override / kick.
 * Kick assumes the seat was already removed by `applyAction(kick_player)`.
 */
export function planUserDetach(input: {
	reason: DetachReason
	state: GameState
	userId: UserId
	/** True when another socket for this user is still open (socket-close only). */
	stillConnected: boolean
}): DetachPlan | null {
	const { reason, state, userId, stillConnected } = input
	switch (reason) {
		case "socket-close":
			return planSocketCloseDetach(state, userId, stillConnected)
		case "force-override":
			return planForceOverrideDetach(state, userId)
		case "kick":
			return planKickDetach(state)
		default: {
			const _exhaustive: never = reason
			return _exhaustive
		}
	}
}

/** Abandon an in-progress seat by handing control to the bot AI. */
function applyForceOverrideHandoff(state: GameState, userId: UserId): UserDetachMutation | null {
	if (state.phase === "finished") return null

	const player = state.players.find(p => p.userId === userId)
	if (!player || isBotPlayer(player)) return null

	return {
		kind: "handoff-to-bot",
		next: {
			...appendLog(state, { kind: "player_disconnected", userId }),
			players: state.players.map(p => (p.userId === userId ? { ...p, isBot: true } : p)),
			disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== userId),
		},
	}
}

function planSocketCloseDetach(
	state: GameState,
	userId: UserId,
	stillConnected: boolean,
): DetachPlan | null {
	if (stillConnected) return null
	const mutation = applyUserDetachMutation(state, userId, "socket-close")
	if (!mutation) return null

	const membership = disconnectMembershipAction(mutation.next.phase)
	switch (membership) {
		case "pending-reconnect": {
			const seated = mutation.next.players.some(p => p.userId === userId)
			return {
				mutation,
				epilogue: seated
					? [
							{
								type: "notify",
								body: {
									type: "room_disconnected",
									payload: {
										roomId: mutation.next.roomId,
										roomName: mutation.next.name,
									},
								},
							},
						]
					: [],
				runBots: false,
			}
		}
		case "release":
			return {
				mutation,
				epilogue: [{ type: "release" }],
				runBots: false,
			}
		default: {
			const _exhaustive: never = membership
			return _exhaustive
		}
	}
}

function planForceOverrideDetach(state: GameState, userId: UserId): DetachPlan | null {
	if (!state.players.some(p => p.userId === userId)) return null
	const mutation = applyUserDetachMutation(state, userId, "force-override")
	return {
		mutation,
		epilogue: [
			{ type: "notify", body: { type: "room_closed", payload: { roomId: state.roomId } } },
			// Close before bot turns so the abandoned human cannot playAction mid-handoff.
			{
				type: "closeSockets",
				code: RECONNECT_SUPERSEDED_CLOSE_CODE,
				reason: RECONNECT_SUPERSEDED_REASON,
			},
			{ type: "release" },
		],
		runBots: mutation?.kind === "handoff-to-bot",
	}
}

/** Post-removal membership epilogue after `kick_player` already cleared the seat. */
function planKickDetach(state: GameState): DetachPlan {
	return {
		mutation: null,
		epilogue: [
			{ type: "closeSockets", code: 1008, reason: "Kicked from room" },
			{ type: "notify", body: { type: "room_kicked", payload: { roomId: state.roomId } } },
			{ type: "release" },
		],
		runBots: false,
	}
}
