// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Durable Object fetch handlers on effect/http.
import * as Cloudflare from "@alchemy.run/cloudflare"
import { SeatId } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import {
	ClientFrame,
	inactiveClose,
	joinRequested,
	maxClientFrame,
	removedClose,
	type RoomRefusal,
	ServerFrame,
	type ServerMessage,
} from "@settle/protocol"
import {
	Array,
	Clock,
	Config,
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
	absentOf,
	clockChanged,
	clockOf,
	dueOf,
	publicClocks,
	RoomClocks,
	scaledClockRules,
} from "./clock"
import {
	claimSeat,
	createRoom,
	Entropy,
	heldSeat,
	holds,
	readStored,
	type RoomState,
	SecretHash,
	SocketSeat,
	socketFate,
	type StoredRead,
	viewFor,
	writeStored,
} from "./room-state"
import { admit, arm, catchUp, handle, heuristicBot } from "./timeouts"

const roomKey = "room"

/**
 * Multiplies every decision clock and the bot's pace. Read only from the
 * worker's own environment, so no client can set it; unset or invalid keeps
 * the production clocks. Local journeys set it to run with short clocks.
 */
export const clockScaleKey = "SETTLE_CLOCK_SCALE"

export const clockScale = Config.Number(clockScaleKey).pipe(
	Config.withDefault(1),
	Effect.orElseSucceed(() => 1),
)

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

				const scale = yield* clockScale
				const rules = scaledClockRules(scale)

				/** Server randomness, the clock rules, and the bot an expired decision goes to. */
				const services = Layer.mergeAll(
					Layer.succeed(Entropy, {
						below: bound => uniformBelow(bound).pipe(Effect.provideContext(crypto)),
					}),
					Layer.succeed(RoomClocks, rules),
					heuristicBot,
				)

				// One line per in-memory instance, so a wake from hibernation is visible in the log.
				yield* Effect.logInfo("GameRoom instance started", { clockScale: scale })
				let cached = Option.none<RoomState>()

				/**
				 * Points the Durable Object's one alarm at the room's earliest deadline, or
				 * clears it when no clock runs. Alarms persist, so a sleeping or restarted
				 * room still wakes for its deadline.
				 */
				const syncAlarm = (room: RoomState) =>
					Option.match(dueOf(clockOf(room)), {
						onNone: () => state.storage.deleteAlarm(),
						onSome: ({ at }) => state.storage.setAlarm(at),
					})

				const save = Effect.fn(function* (room: RoomState) {
					const encoded = yield* writeStored(room)
					yield* state.storage.put(roomKey, encoded)
					yield* syncAlarm(room)
					cached = Option.some(room)
				})

				/**
				 * Reads the room once per instance. An unreadable record is never cached or
				 * overwritten. A record from before clocks gets fresh ones, and the alarm is
				 * pointed at the stored deadline again.
				 */
				const load = Effect.gen(function* () {
					if (Option.isSome(cached))
						return { kind: "ready", room: cached.value } satisfies StoredRead
					const raw = yield* state.storage.get<string>(roomKey)
					const read = yield* readStored(Option.fromNullishOr(raw))

					if (read.kind === "unavailable")
						yield* Effect.logError("GameRoom stored record unreadable")

					if (read.kind !== "ready") return read
					const armed = yield* arm(read.room).pipe(Effect.provide(services))

					if (clockChanged({ before: clockOf(read.room), after: clockOf(armed) }))
						yield* save(armed)
					else {
						yield* syncAlarm(armed)
						cached = Option.some(armed)
					}

					return { kind: "ready", room: armed } satisfies StoredRead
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

				const closeInactive = (socket: Cloudflare.WebSocket) =>
					closeSocket(socket, inactiveClose.code, inactiveClose.reason)

				/**
				 * The only writer of `View` frames. The seat comes from the socket's own
				 * attachment, and only while its credential is still the room's for that
				 * seat: a removed seat's socket is closed and gets nothing more. So is an
				 * absent seat's: every save is followed by a broadcast, so the event that
				 * marks a seat absent closes its sockets for inactivity.
				 */
				const sendView = Effect.fn(function* (socket: Cloudflare.WebSocket) {
					const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

					if (Option.isNone(attachment)) return yield* closeSocket(socket, 1008, "no seat")
					const read = yield* load

					if (read.kind !== "ready") return yield* closeSocket(socket, 1011, "room-unavailable")

					const fate = socketFate({ room: read.room, ...attachment.value })

					if (fate === "removed") return yield* closeRemoved(socket)

					if (fate === "inactive") return yield* closeInactive(socket)

					const now = yield* Clock.currentTimeMillis

					yield* send(socket, {
						kind: "view",
						version: read.room.version,
						view: viewFor({ room: read.room, viewer: attachment.value.seat }),
						clocks: publicClocks({ room: read.room, now }),
						absent: absentOf(read.room),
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

								// Only a socket marked as the player's own join takes an absent seat back,
								// before it gets a view. An unmarked socket of an absent seat, such as a
								// tab reconnecting on its own, is closed for inactivity by `sendView`.
								const joined = yield* admit({
									room: read.room,
									seat: seat.value,
									join: joinRequested(request.url),
								}).pipe(Effect.provide(services))

								const changed = joined.room !== read.room

								if (changed) yield* save(joined.room)

								const [response, socket] = yield* Cloudflare.upgrade({
									tags: [`seat:${seat.value}`],
								})

								yield* socket
									.setAttachment(SocketSeat, { seat: seat.value, hash: credential.hash })
									.pipe(Effect.orDie)

								// Every seat sees the seat back, and any room move made on the way.
								if (changed) yield* broadcast
								else yield* sendView(socket)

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

						// Room moves already due go first; a move after its deadline finds that decision made.
						const { caught, outcome } = yield* handle({
							room: read.room,
							seat: attachment.value.seat,
							message: command,
						}).pipe(Effect.provide(services))

						if (Result.isFailure(outcome)) {
							if (caught.room !== read.room) {
								yield* save(caught.room)
								yield* broadcast
							}

							yield* reject(socket, Option.some(command.id), outcome.failure)

							// The broadcast already closed an absent seat's sockets; this covers one it missed.
							if (outcome.failure.kind === "absent") yield* closeInactive(socket)

							return
						}

						yield* save(outcome.success)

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

					/**
					 * Makes every room move that is due: an expired decision, or the bot's next
					 * move while it plays out a turn. Each run reads the stored room after the
					 * pause, so a seat's move that arrived in between is already applied, and
					 * runs alone like any other event.
					 */
					alarm: () =>
						atomic(
							Effect.gen(function* () {
								const read = yield* load

								if (read.kind !== "ready") return
								const caught = yield* catchUp(read.room).pipe(Effect.provide(services))

								if (caught.room === read.room) return yield* syncAlarm(read.room)

								yield* save(caught.room)
								yield* broadcast
							}),
						),

					webSocketClose: Effect.fn(function* (socket: Cloudflare.WebSocket) {
						yield* closeSocket(socket, 1000, "closed")
					}),
				}
			}),
	).pipe(Effect.provide(cryptoLayer)),
) {}
