import type { UserSessionRpc } from "./user-session-rpc-types"
import * as Cloudflare from "alchemy/Cloudflare"
import { Option } from "effect"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import {
	PendingReconnectRoomSchema,
	type NotifyBody,
	type PendingReconnectRoom,
} from "../../shared/game/protocol/notifications"
import { encodeUserSessionSocketMessage } from "../../shared/game/protocol/session-socket"

const decodePendingReconnectRoom = S.decodeUnknownOption(PendingReconnectRoomSchema)

const PENDING_RECONNECT_KEY = "pendingReconnectRoom:v1"

type UserSessionShape = UserSessionRpc & Cloudflare.DurableObjectShape

/**
 * Per-user reconnect session. Hosted by the Effect worker.
 * `transferredFrom: "Website"` moves the namespace off the Vite worker.
 */
export class UserSession extends Cloudflare.DurableObject<UserSession, UserSessionShape>()(
	"UserSession",
	{ transferredFrom: "Website" },
) {}

const userSessionImpl = Effect.gen(function* () {
	const state = yield* Cloudflare.DurableObjectState

	return Effect.sync(() => {
		const kv = state.storage.kv

		const readPending = () =>
			Effect.sync(() => {
				const decoded = decodePendingReconnectRoom(kv.get(PENDING_RECONNECT_KEY))
				return Option.isSome(decoded) ? decoded.value : null
			})

		const writePending = (room: PendingReconnectRoom | null) =>
			Effect.sync(() => {
				if (room === null) kv.delete(PENDING_RECONNECT_KEY)
				else kv.put(PENDING_RECONNECT_KEY, room)
			})

		const publish = (pendingRoom: PendingReconnectRoom | null) =>
			Effect.gen(function* () {
				const payload = encodeUserSessionSocketMessage({ pendingRoom })
				for (const socket of yield* state.getWebSockets()) {
					yield* socket.send(payload)
				}
			})

		const clearIfRoom = (roomId: string) =>
			Effect.gen(function* () {
				const pending = yield* readPending()
				if (pending?.roomId === roomId) yield* writePending(null)
			})

		return {
			notify: (body: NotifyBody) =>
				Effect.gen(function* () {
					switch (body.type) {
						case "room_disconnected": {
							yield* writePending(body.payload)
							yield* publish(body.payload)
							break
						}
						case "room_reconnected":
						case "room_kicked":
						case "room_closed": {
							yield* clearIfRoom(body.payload.roomId)
							yield* publish(null)
							break
						}
						default: {
							const unreachable: never = body
							return unreachable
						}
					}
				}).pipe(Effect.asVoid),
			fetch: Effect.gen(function* () {
				const [response, socket] = yield* Cloudflare.upgrade()
				kv.put("online", true)
				yield* socket.send(encodeUserSessionSocketMessage({ pendingRoom: yield* readPending() }))
				return response
			}),
			webSocketMessage: () => Effect.void,
			webSocketClose: (
				socket: Cloudflare.WebSocket,
				_code: number,
				_reason: string,
				_wasClean: boolean,
			) =>
				Effect.sync(() => {
					const others = state.raw.getWebSockets().filter(open => open !== socket.ws)
					if (others.length === 0) kv.put("online", false)
				}),
			webSocketError: () => Effect.void,
		}
	})
})

export const UserSessionLive = UserSession.make(userSessionImpl)
