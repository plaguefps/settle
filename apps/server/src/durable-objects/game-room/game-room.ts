// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Durable Object fetch handlers on effect/http.
import * as Cloudflare from "@alchemy.run/cloudflare"
import { SeatId } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import {
	ClientFrame,
	maxClientFrame,
	type RoomRefusal,
	seatCookie,
	SeatSecret,
	ServerFrame,
	type ServerMessage,
} from "@settle/protocol"
import { Effect, Layer, Option, Predicate, Result, Schema, String as Str } from "effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { hashSecret, sameOrigin, uniformBelow } from "../../secrets"
import {
	claimSeat,
	createRoom,
	Entropy,
	type RoomState,
	SecretHash,
	seatOf,
	settle,
	step,
	StoredRoom,
	viewFor,
} from "./room-state"

/** The only per-socket state. It survives hibernation and stays far below the 16 KiB limit. */
const SocketSeat = Schema.Struct({ seat: SeatId })

const roomKey = "room"

const cryptoEntropy = Layer.succeed(Entropy, {
	below: bound => Effect.sync(() => uniformBelow(bound)),
})

const refuse = (status: number, kind: RoomRefusal["kind"]) =>
	HttpServerResponse.jsonUnsafe({ kind } satisfies RoomRefusal, { status })

export type CreateOutcome = { readonly kind: "created" } | RoomRefusal

export type ClaimOutcome = { readonly kind: "claimed"; readonly seat: SeatId } | RoomRefusal

export default class GameRoom extends Cloudflare.DurableObject<GameRoom>()(
	"GameRoom",
	Effect.map(Effect.service(Cloudflare.DurableObjectState), state =>
		Effect.gen(function* () {
			// One line per in-memory instance, so a wake from hibernation is visible in the log.
			yield* Effect.logInfo("GameRoom instance started")
			let cached = Option.none<RoomState>()

			const load = Effect.gen(function* () {
				if (Option.isSome(cached)) return cached
				const raw = yield* state.storage.get<string>(roomKey)
				const stored = Option.fromNullishOr(raw)

				if (Option.isNone(stored)) return Option.none<RoomState>()
				// Only this object writes the key, always through the same codec.
				const room = yield* Schema.decodeEffect(StoredRoom)(stored.value).pipe(Effect.orDie)
				cached = Option.some(room)

				return cached
			})

			const save = Effect.fn(function* (room: RoomState) {
				const encoded = yield* Schema.encodeEffect(StoredRoom)(room).pipe(Effect.orDie)
				yield* state.storage.put(roomKey, encoded)
				cached = Option.some(room)
			})

			/** Encodes through the `ServerMessage` schema, so nothing outside it can reach a socket. */
			const send = Effect.fn(function* (socket: Cloudflare.WebSocket, message: ServerMessage) {
				const frame = yield* Schema.encodeEffect(ServerFrame)(message).pipe(Effect.orDie)

				// A socket closed by its peer rejects sends; the next connect gets a fresh view.
				yield* Effect.try(() => socket.ws.send(frame)).pipe(Effect.ignore)
			})

			const closeSocket = (socket: Cloudflare.WebSocket, code: number, reason: string) =>
				Effect.try(() => socket.ws.close(code, reason)).pipe(Effect.ignore)

			/** The only writer of `View` frames. The seat comes from the socket's own attachment. */
			const sendView = Effect.fn(function* (socket: Cloudflare.WebSocket) {
				const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

				if (Option.isNone(attachment)) return yield* closeSocket(socket, 1008, "no seat")
				const room = yield* load

				if (Option.isNone(room)) return yield* closeSocket(socket, 1011, "no room")

				yield* send(socket, {
					kind: "view",
					version: room.value.version,
					view: viewFor({ room: room.value, viewer: attachment.value.seat }),
				})
			})

			const broadcast = Effect.gen(function* () {
				for (const socket of yield* state.getWebSockets()) yield* sendView(socket)
			})

			const reject = (
				socket: Cloudflare.WebSocket,
				id: Option.Option<number>,
				reason: Extract<ServerMessage, { kind: "rejected" }>["reason"],
			) => send(socket, { kind: "rejected", id, reason })

			return {
				create: (hash: string) =>
					Effect.gen(function* () {
						const decoded = Schema.decodeOption(SecretHash)(hash)

						if (Option.isNone(decoded)) return { kind: "malformed" } satisfies CreateOutcome

						const existing = yield* load

						if (Option.isSome(existing)) return { kind: "room-exists" } satisfies CreateOutcome
						const board = yield* createBaseBoard({ seed: uniformBelow(2 ** 32) }).pipe(Effect.orDie)
						yield* save(createRoom({ board, hash: decoded.value }))

						return { kind: "created" } satisfies CreateOutcome
					}),

				claim: (seat: string, hash: string) =>
					Effect.gen(function* () {
						const decoded = Schema.decodeUnknownOption(
							Schema.Struct({ seat: SeatId, hash: SecretHash }),
						)({
							seat,
							hash,
						})

						if (Option.isNone(decoded)) return { kind: "malformed" } satisfies ClaimOutcome
						const room = yield* load

						if (Option.isNone(room)) return { kind: "no-room" } satisfies ClaimOutcome
						const claimed = claimSeat({ room: room.value, ...decoded.value })

						if (Result.isFailure(claimed)) return claimed.failure satisfies ClaimOutcome
						yield* save(claimed.success)
						yield* broadcast

						return { kind: "claimed", seat: decoded.value.seat } satisfies ClaimOutcome
					}),

				fetch: Effect.gen(function* () {
					const request = yield* HttpServerRequest

					if (!sameOrigin(request.headers)) return refuse(403, "forbidden-origin")

					if (
						!Option.exists(
							Option.fromNullishOr(request.headers.upgrade),
							upgrade => Str.toLowerCase(upgrade) === "websocket",
						)
					)
						return refuse(426, "malformed")
					const secret = Schema.decodeUnknownOption(SeatSecret)(request.cookies[seatCookie])

					if (Option.isNone(secret)) return refuse(401, "no-seat")
					const hash = yield* hashSecret(secret.value)
					const room = yield* load

					if (Option.isNone(room)) return refuse(404, "no-room")
					const seat = seatOf({ room: room.value, hash })

					if (Option.isNone(seat)) return refuse(401, "no-seat")
					const [response, socket] = yield* Cloudflare.upgrade({ tags: [`seat:${seat.value}`] })
					yield* socket.setAttachment(SocketSeat, { seat: seat.value }).pipe(Effect.orDie)
					yield* sendView(socket)

					return response
				}),

				webSocketMessage: Effect.fn(function* (
					socket: Cloudflare.WebSocket,
					message: string | ArrayBuffer,
				) {
					if (!Predicate.isString(message))
						return yield* reject(socket, Option.none(), { kind: "malformed" })

					if (message.length > maxClientFrame) {
						yield* reject(socket, Option.none(), { kind: "too-large" })

						return yield* closeSocket(socket, 1009, "frame too large")
					}

					const decoded = yield* Schema.decodeEffect(ClientFrame)(message).pipe(Effect.result)

					if (Result.isFailure(decoded))
						return yield* reject(socket, Option.none(), { kind: "malformed" })
					const command = decoded.success
					const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

					if (Option.isNone(attachment)) return yield* closeSocket(socket, 1008, "no seat")
					const room = yield* load

					if (Option.isNone(room)) return yield* closeSocket(socket, 1011, "no room")
					const stepped = step({ room: room.value, seat: attachment.value.seat, message: command })

					if (Result.isFailure(stepped))
						return yield* reject(socket, Option.some(command.id), stepped.failure)

					const settled = yield* settle(stepped.success).pipe(Effect.provide(cryptoEntropy))
					yield* save(settled)
					yield* send(socket, { kind: "accepted", id: command.id })
					yield* broadcast
				}),

				webSocketClose: Effect.fn(function* (socket: Cloudflare.WebSocket) {
					yield* closeSocket(socket, 1000, "closed")
				}),
			}
		}),
	),
) {}
