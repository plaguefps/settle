// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Durable Object fetch handlers on effect/http.
import * as Cloudflare from "@alchemy.run/cloudflare"
import { SeatId } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import {
	ClientFrame,
	maxClientFrame,
	removedClose,
	type RoomRefusal,
	ServerFrame,
	type ServerMessage,
} from "@settle/protocol"
import {
	Array,
	Effect,
	Layer,
	Option,
	Predicate,
	Result,
	Scheduler,
	Schema,
	String as Str,
} from "effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { heldHashes } from "../../seat-cookies"
import { type Crypto, cryptoLayer, requestOrigin, uniformBelow } from "../../secrets"
import {
	claimSeat,
	createRoom,
	Entropy,
	heldSeat,
	holds,
	readStored,
	type RoomState,
	SecretHash,
	settle,
	step,
	type StoredRead,
	viewFor,
	writeStored,
} from "./room-state"

/**
 * The only per-socket state: the seat and the credential hash the socket was
 * accepted with. It survives hibernation and stays far below the 16 KiB limit.
 */
const SocketSeat = Schema.Struct({ seat: SeatId, hash: SecretHash })

const roomKey = "room"

const refuse = (status: number, kind: RoomRefusal["kind"]) =>
	HttpServerResponse.jsonUnsafe({ kind } satisfies RoomRefusal, { status })

export type CreateOutcome = { readonly kind: "created" } | RoomRefusal

export type ClaimOutcome =
	| { readonly kind: "claimed"; readonly seat: SeatId; readonly fresh: boolean }
	| RoomRefusal

export default class GameRoom extends Cloudflare.DurableObject<GameRoom>()(
	"GameRoom",
	Effect.map(
		Effect.all([Effect.service(Cloudflare.DurableObjectState), Effect.context<Crypto>()]),
		([state, crypto]) =>
			Effect.gen(function* () {
				/**
				 * Runs one handler with the crypto services and without yielding to the
				 * Effect scheduler. A scheduler yield is a macrotask, which would open the
				 * Durable Object's input gate between reading and writing the room. Real
				 * awaits still yield; every SecureRandom draw is synchronous.
				 */
				const atomic = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
					effect.pipe(
						Effect.provideContext(crypto),
						Effect.provideService(Scheduler.PreventSchedulerYield, true),
					)

				const entropy = Layer.succeed(Entropy, {
					below: bound => uniformBelow(bound).pipe(Effect.provideContext(crypto)),
				})

				// One line per in-memory instance, so a wake from hibernation is visible in the log.
				yield* Effect.logInfo("GameRoom instance started")
				let cached = Option.none<RoomState>()

				/** Reads the room once per instance. An unreadable record is never cached or overwritten. */
				const load = Effect.gen(function* () {
					if (Option.isSome(cached))
						return { kind: "ready", room: cached.value } satisfies StoredRead
					const raw = yield* state.storage.get<string>(roomKey)
					const read = yield* readStored(Option.fromNullishOr(raw))

					if (read.kind === "ready") cached = Option.some(read.room)

					if (read.kind === "unavailable")
						yield* Effect.logError("GameRoom stored record unreadable")

					return read
				})

				const save = Effect.fn(function* (room: RoomState) {
					const encoded = yield* writeStored(room)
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

				const closeRemoved = (socket: Cloudflare.WebSocket) =>
					closeSocket(socket, removedClose.code, removedClose.reason)

				/**
				 * The only writer of `View` frames. The seat comes from the socket's own
				 * attachment, and only while its credential is still the room's for that
				 * seat: a removed seat's socket is closed and gets nothing more.
				 */
				const sendView = Effect.fn(function* (socket: Cloudflare.WebSocket) {
					const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

					if (Option.isNone(attachment)) return yield* closeSocket(socket, 1008, "no seat")
					const read = yield* load

					if (read.kind !== "ready") return yield* closeSocket(socket, 1011, "room-unavailable")

					if (!holds({ room: read.room, ...attachment.value })) return yield* closeRemoved(socket)

					yield* send(socket, {
						kind: "view",
						version: read.room.version,
						view: viewFor({ room: read.room, viewer: attachment.value.seat }),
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
						atomic(
							Effect.gen(function* () {
								const decoded = Schema.decodeOption(SecretHash)(hash)

								if (Option.isNone(decoded)) return { kind: "malformed" } satisfies CreateOutcome
								const read = yield* load

								if (read.kind === "unavailable")
									return { kind: "room-unavailable" } satisfies CreateOutcome

								if (read.kind === "ready") return { kind: "room-exists" } satisfies CreateOutcome
								const seed = yield* uniformBelow(2 ** 32)
								const board = yield* createBaseBoard({ seed }).pipe(Effect.orDie)
								yield* save(createRoom({ board, hash: decoded.value }))

								return { kind: "created" } satisfies CreateOutcome
							}),
						),

					/**
					 * Claims the lowest free seat for `hash`. `held` holds the hash of every seat
					 * cookie the request already carried.
					 */
					claim: (hash: string, held: ReadonlyArray<string>) =>
						atomic(
							Effect.gen(function* () {
								const decoded = Schema.decodeOption(Schema.Struct({ hash: SecretHash }))({ hash })

								if (Option.isNone(decoded)) return { kind: "malformed" } satisfies ClaimOutcome
								const read = yield* load

								if (read.kind === "missing") return { kind: "no-room" } satisfies ClaimOutcome

								if (read.kind === "unavailable")
									return { kind: "room-unavailable" } satisfies ClaimOutcome

								const claimed = claimSeat({
									room: read.room,
									...decoded.value,
									held: Array.getSomes(
										Array.map(held, candidate => Schema.decodeOption(SecretHash)(candidate)),
									),
								})

								if (Result.isFailure(claimed)) return claimed.failure satisfies ClaimOutcome

								if (claimed.success.fresh) {
									yield* save(claimed.success.room)
									yield* broadcast
								}

								return {
									kind: "claimed",
									seat: claimed.success.seat,
									fresh: claimed.success.fresh,
								} satisfies ClaimOutcome
							}),
						),

					fetch: Effect.gen(function* () {
						const request = yield* HttpServerRequest

						if (!requestOrigin(request.headers)) return refuse(403, "forbidden-origin")

						if (
							!Option.exists(
								Option.fromNullishOr(request.headers.upgrade),
								upgrade => Str.toLowerCase(upgrade) === "websocket",
							)
						)
							return refuse(426, "malformed")
						const held = yield* heldHashes(request.headers)

						if (!Array.isArrayNonEmpty(held)) return refuse(401, "no-seat")

						return yield* atomic(
							Effect.gen(function* () {
								const read = yield* load

								if (read.kind === "missing") return refuse(404, "no-room")

								if (read.kind === "unavailable") return refuse(503, "room-unavailable")
								const holding = heldSeat({ room: read.room, held })

								if (Result.isFailure(holding)) return refuse(409, "ambiguous-seat")
								const seat = holding.success

								if (Option.isNone(seat)) return refuse(401, "no-seat")

								// The held seat's stored hash; `heldSeat` matched one of the request's cookies to it.
								const credential = Option.getOrThrow(
									Array.findFirst(read.room.seats, claimed => claimed.seat === seat.value),
								)

								const [response, socket] = yield* Cloudflare.upgrade({
									tags: [`seat:${seat.value}`],
								})

								yield* socket
									.setAttachment(SocketSeat, { seat: seat.value, hash: credential.hash })
									.pipe(Effect.orDie)
								yield* sendView(socket)

								return response
							}),
						)
					}).pipe(Effect.provideContext(crypto)),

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
						const read = yield* load

						if (read.kind !== "ready") {
							yield* reject(socket, Option.some(command.id), { kind: "room-unavailable" })

							return yield* closeSocket(socket, 1011, "room-unavailable")
						}

						// A socket whose seat was removed acts for nobody, whatever its frame says.
						if (!holds({ room: read.room, ...attachment.value })) return yield* closeRemoved(socket)

						const stepped = step({ room: read.room, seat: attachment.value.seat, message: command })

						if (Result.isFailure(stepped))
							return yield* reject(socket, Option.some(command.id), stepped.failure)

						const settled = yield* settle(stepped.success).pipe(Effect.provide(entropy))
						yield* save(settled)

						// A removed seat's sockets close before anyone sees the new lobby, so none of
						// them can receive a later frame; `sendView` would refuse them anyway.
						if (command.kind === "remove")
							for (const other of yield* state.getWebSockets()) {
								const seated = yield* other.getAttachment(SocketSeat).pipe(Effect.option)

								if (Option.exists(seated, ({ seat }) => seat === command.seat))
									yield* closeRemoved(other)
							}

						// The caller's View goes before its Accepted. On loopback the reverse order left
						// the larger View waiting about 40 ms behind the small Accepted frame (TCP
						// delayed ACK), which delayed the caller's own update. Clients accept either order.
						yield* sendView(socket)
						yield* send(socket, { kind: "accepted", id: command.id })

						for (const other of yield* state.getWebSockets())
							if (other.ws !== socket.ws) yield* sendView(other)
					}, atomic),

					webSocketClose: Effect.fn(function* (socket: Cloudflare.WebSocket) {
						yield* closeSocket(socket, 1000, "closed")
					}),
				}
			}),
	).pipe(Effect.provide(cryptoLayer)),
) {}
