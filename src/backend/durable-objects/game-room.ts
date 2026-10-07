import type { GameRoomRpc } from "./game-room-rpc-types"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"

type GameRoomShape = GameRoomRpc & Cloudflare.DurableObjectShape

/**
 * Authoritative game room. Hosted by the Effect worker.
 * `transferredFrom: "Website"` moves the namespace off the Vite worker.
 */
export class GameRoom extends Cloudflare.DurableObject<GameRoom, GameRoomShape>()("GameRoom", {
	transferredFrom: "Website",
}) {}

const gameRoomImpl = Effect.gen(function* () {
	const state = yield* Cloudflare.DurableObjectState

	return Effect.gen(function* () {
		// Loaded here, not at module scope: Alchemy evaluates this file with a tsconfig
		// that does not apply `@/` paths. The worker bundle resolves those paths.
		const { GameRoomRuntime } = yield* Effect.promise(() => import("./game-room-runtime.ts"))
		const room = new GameRoomRuntime(state)
		yield* room.start()
		const handlers = room.handlers()
		return {
			create: handlers.create,
			join: handlers.join,
			getSnapshot: handlers.getSnapshot,
			playAction: handlers.playAction,
			alarm: () => handlers.alarm(),
			fetch: Effect.gen(function* () {
				const request = yield* HttpServerRequest.HttpServerRequest
				const [response, socket] = yield* Cloudflare.upgrade()
				const url = new URL(request.url, "http://room.internal")
				yield* handlers.fetch(socket, url)
				return response
			}),
			webSocketMessage: () => Effect.void,
			webSocketClose: (
				socket: Cloudflare.WebSocket,
				_code: number,
				_reason: string,
				_wasClean: boolean,
			) => handlers.closeSocket(socket) as Effect.Effect<void>,
			webSocketError: () => Effect.void,
		}
	})
})

export const GameRoomLive = GameRoom.make(gameRoomImpl)
