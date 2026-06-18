import type { GamePublicState, GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { getCurrentAgent, type Connection } from "agents"
import { Effect } from "effect"
import { toPlayerPrivateState, toPublicState } from "@/shared/game/core/state-types"
import { createEnvelope } from "@/shared/game/protocol"
import { connSend } from "@/shared/game/protocol/ws"

/** Minimal surface for publishing Agent public state from authoritative KV state. */
export type PublicStatePublisher = {
	setState(state: GamePublicState | null): void
	isConnectionReadonly(connection: Connection): boolean
	setConnectionReadonly(connection: Connection, readonly: boolean): void
}

/**
 * Publishes shared public state via Agents sync.
 * Readonly WebSocket/RPC frames block `setState`; briefly lift readonly on the
 * active server connection so authoritative updates still broadcast immediately.
 */
export function publishPublicState(publisher: PublicStatePublisher, publicState: GamePublicState) {
	const { connection } = getCurrentAgent()
	const readonlyConnection =
		connection && publisher.isConnectionReadonly(connection) ? connection : undefined
	if (readonlyConnection) publisher.setConnectionReadonly(readonlyConnection, false)
	try {
		publisher.setState(publicState)
	} finally {
		if (readonlyConnection) publisher.setConnectionReadonly(readonlyConnection, true)
	}
}

/** Single entry point: project authoritative state and publish to all Agent clients. */
export function publishFromAuthoritativeState(
	publisher: PublicStatePublisher,
	gameState: GameState,
) {
	publishPublicState(publisher, toPublicState(gameState))
}

export function sendPrivateStateToConnection(
	connection: Connection,
	gameState: GameState,
	userId: UserId,
) {
	const privateState = toPlayerPrivateState(gameState, userId)
	if (!privateState) return Effect.void
	return connSend(connection, createEnvelope("event", "private", privateState))
}

export function syncPrivateStatesForConnections<T extends { userId?: UserId }>(
	getConnections: () => Iterable<Connection<T>>,
	gameState: GameState,
) {
	return Effect.gen(function* () {
		for (const conn of getConnections()) {
			const userId = conn.state?.userId
			if (userId) {
				yield* sendPrivateStateToConnection(conn, gameState, userId)
			}
		}
	})
}
