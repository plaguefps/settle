import type { GameState } from "@/shared/game/protocol/state/game"
import type { LobbyRpcError } from "@/shared/rpc"
import type { ReconnectToken, UserId } from "@/shared/types/ids"
import type { Connection, ConnectionContext } from "agents"
import { Effect } from "effect"
import { decodeGameRoomConnectQuery } from "@/backend/durable-objects/game-room-connect-query"
import { notifyUserSession, releaseUserRoom } from "@/backend/durable-objects/game-room-membership"
import { resolveReconnectSession } from "@/backend/durable-objects/reconnect-session"
import {
	planUserDetach,
	type DetachPlan,
	type DetachReason,
} from "@/backend/durable-objects/user-detach"
import { isBotPlayer, isBotUserId } from "@/shared/game/bots/bot-player"
import { appendLog } from "@/shared/game/core/game-log"
import {
	createEnvelope,
	RECONNECT_SUPERSEDED_CLOSE_CODE,
	RECONNECT_SUPERSEDED_REASON,
} from "@/shared/game/protocol"
import { connClose, connSend } from "@/shared/game/protocol/ws"

export type SessionConnectionState = {
	userId: UserId
	displayName: string
	reconnectToken: ReconnectToken
}

/** Host callbacks GameRoom provides to session connect/detach helpers. */
export type GameRoomSessionHost = {
	env: Env
	getGameState: () => GameState | null
	setGameState: (state: GameState | null) => void
	getConnections: () => Iterable<Connection<SessionConnectionState>>
	clearRoomIdle: () => void
	markRoomIdleIfEmpty: () => void
	persist: () => void
	commitAndBroadcast: (options?: { registry?: boolean }) => Effect.Effect<void, LobbyRpcError>
	syncClients: () => Effect.Effect<void>
	runBotTurns: () => Effect.Effect<boolean, LobbyRpcError>
}

/** Handles a new GameRoom WebSocket: membership checks, reconnect token, sync. */
export function handleGameRoomConnect(
	host: GameRoomSessionHost,
	connection: Connection<SessionConnectionState>,
	ctx: ConnectionContext,
) {
	return Effect.gen(function* () {
		const url = new URL(ctx.request.url)
		const gameState = host.getGameState()

		if (!gameState) {
			connection.close(1008, "Room not found")
			return
		}

		const query = decodeGameRoomConnectQuery(url.searchParams)
		if (!query) {
			connection.close(1008, "Invalid or missing userId")
			return
		}
		const { userId, displayName, token: presentedToken } = query

		if (isBotUserId(userId)) {
			connection.close(1008, "Bots cannot connect via WebSocket")
			return
		}

		const seated = gameState.players.find(p => p.userId === userId)
		if (!seated) {
			connection.close(1008, "Not a member of this room")
			return
		}
		// Force-override hands the seat to AI; do not accept a human WebSocket on it.
		if (isBotPlayer(seated)) {
			connection.close(1008, "Seat was handed to AI")
			return
		}

		const { hasOtherConnections, activeToken } = findOtherUserSession(host, userId, connection)
		const decision = resolveReconnectSession({
			presentedToken,
			activeToken,
			hasOtherConnections,
		})
		switch (decision.action) {
			case "reject":
				connection.close(decision.code, decision.reason)
				return
			case "accept":
				break
			default: {
				const _exhaustive: never = decision
				return _exhaustive
			}
		}

		host.clearRoomIdle()
		connection.setState({
			userId,
			displayName,
			reconnectToken: decision.reconnectToken,
		})
		yield* closeSocketsForUser(host, userId, {
			except: connection,
			code: RECONNECT_SUPERSEDED_CLOSE_CODE,
			reason: RECONNECT_SUPERSEDED_REASON,
		})
		yield* connSend(
			connection,
			createEnvelope("event", "reconnect_token", { token: decision.reconnectToken }),
		)

		yield* markPlayerConnected(host, userId)
		const botMoved = yield* host.runBotTurns()
		// Bot steps already commitAndBroadcast; only refresh clients when nothing else ran.
		if (!botMoved) yield* host.syncClients()
	})
}

/**
 * Shared detach applicator: plan → mutate → membership / socket epilogue.
 * Join/create are the only claim sites; this owns release / pending-reconnect / force epilogue.
 */
export function detachGameRoomUser(
	host: GameRoomSessionHost,
	userId: UserId,
	reason: DetachReason,
	options?: { except?: Connection },
) {
	return Effect.gen(function* () {
		const gameState = host.getGameState()
		if (!gameState) return

		const stillConnected =
			reason === "socket-close" ? yield* isUserConnected(host, userId, options?.except) : false

		const plan = planUserDetach({
			reason,
			state: gameState,
			userId,
			stillConnected,
		})
		if (!plan) return

		yield* applyDetachPlan(host, userId, plan)
	})
}

function applyDetachPlan(host: GameRoomSessionHost, userId: UserId, plan: DetachPlan) {
	return Effect.gen(function* () {
		if (plan.mutation) {
			host.setGameState(plan.mutation.next)
			yield* host.commitAndBroadcast({ registry: plan.mutation.kind === "lobby-leave" })
		}

		const state = host.getGameState()
		if (!state) return
		const { roomId } = state

		for (const step of plan.epilogue) {
			switch (step.type) {
				case "notify":
					yield* notifyUserSession(host.env, userId, step.body)
					break
				case "closeSockets":
					yield* closeSocketsForUser(host, userId, {
						code: step.code,
						reason: step.reason,
					})
					break
				case "release":
					// No-op when claim-before-leave already moved activeRoom; clears on standalone forceLeave.
					yield* releaseUserRoom(host.env, userId, roomId)
					break
				default: {
					const _exhaustive: never = step
					return _exhaustive
				}
			}
		}

		if (plan.runBots) {
			yield* host.runBotTurns()
		}

		host.markRoomIdleIfEmpty()
	})
}

/** Returns whether `userId` still has another open socket (optionally ignoring `except`). */
export function isUserConnected(
	host: GameRoomSessionHost,
	userId: UserId,
	except?: Connection,
): Effect.Effect<boolean> {
	return Effect.sync(() => {
		for (const conn of host.getConnections()) {
			if (conn === except) continue
			if (conn.state?.userId === userId) return true
		}
		return false
	})
}

/** Clears disconnected status and notifies the user's session DO on reconnect. */
export function markPlayerConnected(
	host: GameRoomSessionHost,
	userId: UserId,
): Effect.Effect<void> {
	return Effect.gen(function* () {
		const gameState = host.getGameState()
		if (!gameState) return

		const wasDisconnected = gameState.disconnectedUserIds.includes(userId)
		if (!wasDisconnected) return

		const next = {
			...appendLog(gameState, { kind: "player_reconnected", userId }),
			disconnectedUserIds: gameState.disconnectedUserIds.filter(id => id !== userId),
		}
		host.setGameState(next)
		host.persist()
		yield* notifyUserSession(host.env, userId, {
			type: "room_reconnected",
			payload: { roomId: next.roomId },
		})
	})
}

/** Finds other live sockets for `userId` and their active reconnect token. */
export function findOtherUserSession(
	host: GameRoomSessionHost,
	userId: UserId,
	except: Connection,
): { hasOtherConnections: boolean; activeToken: ReconnectToken | null } {
	let hasOtherConnections = false
	let activeToken: ReconnectToken | null = null
	for (const conn of host.getConnections()) {
		if (conn === except) continue
		if (conn.state?.userId !== userId) continue
		hasOtherConnections = true
		activeToken ??= conn.state.reconnectToken
	}
	return { hasOtherConnections, activeToken }
}

/**
 * Closes sockets owned by `userId`.
 * Pass `except` to leave the takeover connection open; defaults to kick close code/reason.
 */
export function closeSocketsForUser(
	host: GameRoomSessionHost,
	userId: UserId,
	options?: { except?: Connection; code?: number; reason?: string },
): Effect.Effect<void> {
	const except = options?.except
	const code = options?.code ?? 1008
	const reason = options?.reason ?? "Kicked from room"
	return Effect.gen(function* () {
		for (const conn of host.getConnections()) {
			if (except && conn === except) continue
			if (conn.state?.userId === userId) {
				yield* connClose(conn, code, reason)
			}
		}
	})
}
