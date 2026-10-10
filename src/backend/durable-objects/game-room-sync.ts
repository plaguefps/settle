import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import type * as Cloudflare from "alchemy/Cloudflare"
import { Effect } from "effect"
import { toPlayerPrivateState, toPublicState } from "@/shared/game/core/state-types"
import { createEnvelope } from "@/shared/game/protocol"

function sendEnvelope(socket: Cloudflare.WebSocket, envelope: ReturnType<typeof createEnvelope>) {
	return socket.send(JSON.stringify(envelope)).pipe(
		Effect.tapError(cause => Effect.logError(cause)),
		Effect.ignore,
	)
}

export function broadcastPublicState(
	sockets: Iterable<Cloudflare.WebSocket>,
	gameState: GameState,
) {
	const payload = createEnvelope("event", "public", toPublicState(gameState))
	return Effect.gen(function* () {
		for (const socket of sockets) {
			yield* sendEnvelope(socket, payload)
		}
	})
}

export function syncPrivateStatesForSockets(
	sockets: Iterable<{ socket: Cloudflare.WebSocket; userId: UserId }>,
	gameState: GameState,
) {
	return Effect.gen(function* () {
		for (const conn of sockets) {
			const privateState = toPlayerPrivateState(gameState, conn.userId)
			if (!privateState) continue
			yield* sendEnvelope(conn.socket, createEnvelope("event", "private", privateState))
		}
	})
}
