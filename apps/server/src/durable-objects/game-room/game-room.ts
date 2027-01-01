// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Durable Object fetch handlers on effect/http.
import * as Cloudflare from "@alchemy.run/cloudflare"
import { SeatId } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import {
	ClientFrame,
	type AvatarKey,
	inactiveClose,
	movedClose,
	joinRequested,
	maxClientFrame,
	type Rejection,
	removedClose,
	type RoomCode,
	type RoomRefusal,
	type RoomSettings,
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
import { type Avatar, avatarKey, guest, SenderText } from "../../auth/profile"
import { heldHashes } from "../../seat-cookies"
import { type Crypto, cryptoLayer, requestOrigin, uniformBelow } from "../../secrets"
import {
	absentOf,
	blockedBy,
	botsOf,
	clockChanged,
	clockOf,
	clocksFor,
	pause,
	resume,
	onlyBotWaits,
	RoomClocks,
	scaledClockRules,
	wakeOf,
} from "./clock"
import {
	claimSeat,
	followSeat,
	createRoom,
	drawColors,
	Entropy,
	handoverOf,
	HandoverText,
	heldSeat,
	holds,
	playersOf,
	probeSeat,
	profilesOf,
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
 * Multiplies every decision clock and the bot's pauses. Read only from the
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

/** `handover` is a {@link HandoverText}. */
export type HandoverOutcome = { readonly kind: "handover"; readonly handover: string } | RoomRefusal

export type NextOutcome = { readonly kind: "next"; readonly code: RoomCode } | RoomRefusal

export type AvatarOutcome = { readonly kind: "avatar"; readonly avatar: Avatar } | RoomRefusal

/** Who a request came from. One that cannot be read leaves its player without a name. */
const readSender = (text: string) =>
	Option.getOrElse(Schema.decodeOption(SenderText)(text), () => guest)

/** A socket's `readyState` while it is open. */
const openState = 1

/** A room's handlers, over its Durable Object's state. Tests run them in-process over a fake one. */
export const gameRoom = Effect.map(
	Effect.all([Effect.service(Cloudflare.DurableObjectState), Effect.context<Crypto>()], {
		concurrency: 1,
	}),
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

			/** Server randomness, the clock rules, and the bot that plays bot seats and expired decisions. */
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
			 * at its deletion while nobody is connected, or clears it when neither
			 * comes. Alarms persist, so a sleeping or restarted room still wakes.
			 */
			const syncAlarm = (room: RoomState) =>
				Option.match(wakeOf({ room, rules }), {
					onNone: () => state.storage.deleteAlarm(),
					onSome: at => state.storage.setAlarm(at),
				})

			/**
			 * Whether any player is connected to `room`: some open socket would get a
			 * view of it. Nothing else decides whether the room runs. workerd may still
			 * list a socket that is closing, so its ready state counts too.
			 */
			const attended = Effect.fn(function* (room: RoomState) {
				for (const socket of yield* state.getWebSockets()) {
					if (socket.ws.readyState !== openState) continue
					const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

					if (Option.exists(attachment, held => socketFate({ room, ...held }) === "view"))
						return true
				}

				return false
			})

			/** The only writer of the room. With no player connected it is stored as paused. */
			const save = Effect.fn(function* (room: RoomState) {
				const now = yield* Clock.currentTimeMillis
				const kept = (yield* attended(room)) ? room : pause({ room, now })
				const encoded = yield* writeStored(kept)
				yield* state.storage.put(roomKey, encoded)
				yield* syncAlarm(kept)
				cached = Option.some(kept)
			})

			/** Deletes everything the room stored. Its code then answers like one that never existed. */
			const erase = Effect.gen(function* () {
				yield* state.storage.deleteAlarm()
				yield* state.storage.deleteAll()
				cached = Option.none()
				yield* Effect.logInfo("GameRoom deleted: nobody was connected")
			})

			/**
			 * Reads the room once per instance. An unreadable record is never cached or
			 * overwritten. A record from before clocks gets fresh ones, and the alarm is
			 * pointed at the stored deadline again.
			 */
			const load = Effect.gen(function* () {
				if (Option.isSome(cached)) return { kind: "ready", room: cached.value } satisfies StoredRead
				const raw = yield* state.storage.get<string>(roomKey)
				const read = yield* readStored(Option.fromNullishOr(raw))

				if (read.kind === "unavailable") yield* Effect.logError("GameRoom stored record unreadable")

				if (read.kind !== "ready") return read
				const armed = yield* arm(read.room).pipe(Effect.provide(services))

				if (clockChanged({ before: clockOf(read.room), after: clockOf(armed) })) yield* save(armed)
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

			/** Closes every socket that `seat` has, before anyone sees the room without it. */
			const closeSeat = (seat: SeatId, { code, reason }: { code: number; reason: string }) =>
				Effect.gen(function* () {
					for (const socket of yield* state.getWebSockets()) {
						const seated = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

						if (Option.exists(seated, held => held.seat === seat))
							yield* closeSocket(socket, code, reason)
					}
				})

			const closeRemoved = (socket: Cloudflare.WebSocket) =>
				closeSocket(socket, removedClose.code, removedClose.reason)

			const closeInactive = (socket: Cloudflare.WebSocket) =>
				closeSocket(socket, inactiveClose.code, inactiveClose.reason)

			/**
			 * The only writer of `RoomSnapshot` frames. The seat comes from the socket's own
			 * attachment, and only while its credential is still the room's for that
			 * seat: a removed seat's socket is closed and gets nothing more. So is an
			 * absent seat's: every save that changes what a seat sees is followed by a
			 * broadcast, so the event that marks a seat absent closes its sockets for
			 * inactivity.
			 */
			const sendViewOf = Effect.fn(function* (
				socket: Cloudflare.WebSocket,
				room: RoomState,
				seat: typeof SocketSeat.Type,
			) {
				const fate = socketFate({ room, ...seat })

				if (fate === "removed") return yield* closeRemoved(socket)

				if (fate === "inactive") return yield* closeInactive(socket)

				const now = yield* Clock.currentTimeMillis

				yield* send(socket, {
					kind: "snapshot",
					version: room.version,
					stage: viewFor({ room: room, viewer: seat.seat }),
					clocks: clocksFor({ room, now, viewer: seat.seat }),
					absent: absentOf(room),
					bots: botsOf(room),
					profiles: profilesOf(room),
					colors: room.colors,
					settings: room.settings,
					blocked: blockedBy({ room, seat: seat.seat }),
				})

				if (room.kind === "playing" && Option.isSome(room.next))
					yield* send(socket, { kind: "next-room" })
			})

			/** Sends a socket the stored room as its seat sees it. */
			const sendView = Effect.fn(function* (socket: Cloudflare.WebSocket) {
				const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

				if (Option.isNone(attachment)) return yield* closeSocket(socket, 1008, "no seat")
				const read = yield* load

				if (read.kind !== "ready") return yield* closeSocket(socket, 1011, "room-unavailable")

				yield* sendViewOf(socket, read.room, attachment.value)
			})

			const broadcast = Effect.gen(function* () {
				for (const socket of yield* state.getWebSockets()) yield* sendView(socket)
			})

			/**
			 * Shows every seat the versions a room went through before the one now stored. It closes no
			 * socket: a seat that was absent then may be back by now, so the stored room decides that.
			 */
			const showPassed = Effect.fn(function* (passed: ReadonlyArray<RoomState>) {
				for (const room of passed)
					for (const socket of yield* state.getWebSockets()) {
						const attachment = yield* socket.getAttachment(SocketSeat).pipe(Effect.option)

						if (Option.isSome(attachment) && socketFate({ room, ...attachment.value }) === "view")
							yield* sendViewOf(socket, room, attachment.value)
					}
			})

			/**
			 * Makes every room move that is due, then pauses the room if no player is
			 * connected any more.
			 */
			const proceed = Effect.fn(function* (room: RoomState) {
				const caught = yield* catchUp(room).pipe(Effect.provide(services))
				const moved = caught.room !== room

				if (!moved && (Option.isSome(room.emptySince) || (yield* attended(room))))
					return yield* syncAlarm(room)

				yield* save(caught.room)

				// A bot that takes longer over its move shows nobody anything new.
				if (moved && !onlyBotWaits({ before: room, after: caught.room })) {
					yield* showPassed(caught.passed)
					yield* broadcast
				}
			})

			/** A socket ended, which may leave nobody connected. */
			const ended = (socket: Cloudflare.WebSocket, code: number, reason: string) =>
				Effect.gen(function* () {
					yield* closeSocket(socket, code, reason)
					const read = yield* load

					if (read.kind === "ready") yield* proceed(read.room)
				})

			const reject = (socket: Cloudflare.WebSocket, id: Option.Option<number>, reason: Rejection) =>
				send(socket, { kind: "rejected", id, reason })

			return {
				/** `sender` is the creator, as {@link SenderText}. */
				create: (hash: string, sender: string, settings: RoomSettings) =>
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
							const colors = yield* drawColors().pipe(Effect.provide(services))
							yield* save(
								createRoom({
									board,
									colors,
									settings,
									hash: decoded.value,
									sender: readSender(sender),
								}),
							)

							return { kind: "created" } satisfies CreateOutcome
						}),
					),

				/**
				 * Claims the lowest free seat for `hash`. `held` holds the hash of every seat
				 * cookie the request already carried, and `sender` who sent it, as {@link SenderText}.
				 * A `probe` only asks which seat the request holds. A `follow` comes from the finished game
				 * with the secret it had there.
				 */
				claim: (
					hash: string,
					held: ReadonlyArray<string>,
					sender: string,
					kind: "claim" | "probe" | "follow",
				) =>
					atomic(
						Effect.gen(function* () {
							const decoded = Schema.decodeOption(Schema.Struct({ hash: SecretHash }))({ hash })

							if (Option.isNone(decoded)) return { kind: "malformed" } satisfies ClaimOutcome
							const read = yield* load

							if (read.kind === "missing") return { kind: "no-room" } satisfies ClaimOutcome

							if (read.kind === "unavailable")
								return { kind: "room-unavailable" } satisfies ClaimOutcome

							const asked = {
								room: read.room,
								...decoded.value,
								sender: readSender(sender),
								held: Array.getSomes(
									Array.map(held, candidate => Schema.decodeOption(SecretHash)(candidate)),
								),
							}

							const claimed = { claim: claimSeat, probe: probeSeat, follow: followSeat }[kind](
								asked,
							)

							if (Result.isFailure(claimed)) return claimed.failure satisfies ClaimOutcome

							if (claimed.success.fresh) {
								yield* save(claimed.success.room)

								// A seat taken over from another browser looks the same to everyone else.
								if (claimed.success.room.version === read.room.version)
									yield* closeSeat(claimed.success.seat, movedClose)
								else yield* broadcast
							}

							return {
								kind: "claimed",
								seat: claimed.success.seat,
								fresh: claimed.success.fresh,
							} satisfies ClaimOutcome
						}),
					),

				/** What the seat that one of `held` holds takes along to the next room. */
				handover: (held: ReadonlyArray<string>) =>
					atomic(
						Effect.gen(function* () {
							const read = yield* load

							if (read.kind === "missing") return { kind: "no-room" } satisfies HandoverOutcome

							if (read.kind === "unavailable")
								return { kind: "room-unavailable" } satisfies HandoverOutcome

							const handover = handoverOf({
								room: read.room,
								held: Array.getSomes(
									Array.map(held, candidate => Schema.decodeOption(SecretHash)(candidate)),
								),
							})

							if (Result.isFailure(handover)) return handover.failure satisfies HandoverOutcome

							return {
								kind: "handover",
								handover: yield* Schema.encodeEffect(HandoverText)(handover.success).pipe(
									Effect.orDie,
								),
							} satisfies HandoverOutcome
						}),
					),

				/**
				 * Makes the room at `code`, which the host just created, the one that follows this game, and
				 * tells every seat. The first one stands, and is the answer to any later call.
				 */
				lead: (code: RoomCode) =>
					atomic(
						Effect.gen(function* () {
							const read = yield* load

							if (read.kind === "unavailable")
								return { kind: "room-unavailable" } satisfies NextOutcome

							if (read.kind === "missing" || read.room.kind !== "playing")
								return { kind: "no-room" } satisfies NextOutcome

							if (Option.isSome(read.room.next))
								return { kind: "next", code: read.room.next.value } satisfies NextOutcome

							yield* save({ ...read.room, next: Option.some(code) })
							yield* broadcast

							return { kind: "next", code } satisfies NextOutcome
						}),
					),

				/** Where the picture that the room's views call `key` is kept. */
				avatar: (key: AvatarKey) =>
					atomic(
						Effect.gen(function* () {
							const read = yield* load

							if (read.kind !== "ready") return { kind: "not-found" } satisfies AvatarOutcome

							return Array.findFirst(
								Array.flatMap(playersOf(read.room), ({ profile }) =>
									profile.pipe(
										Option.flatMap(({ avatar }) => avatar),
										Option.toArray,
									),
								),
								avatar => avatarKey(avatar) === key,
							).pipe(
								Option.match({
									onNone: (): AvatarOutcome => ({ kind: "not-found" }),
									onSome: (avatar): AvatarOutcome => ({ kind: "avatar", avatar }),
								}),
							)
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
								Array.findFirst(playersOf(read.room), player => player.seat === seat.value),
							)

							// Only a socket marked as the player's own join takes an absent seat back,
							// before it gets a view. An unmarked socket of an absent seat, such as a
							// tab reconnecting on its own, is closed for inactivity by `sendView`.
							const joined = yield* admit({
								room: read.room,
								seat: seat.value,
								join: joinRequested(request.url),
							}).pipe(Effect.provide(services))

							const [response, socket] = yield* Cloudflare.upgrade({
								tags: [`seat:${seat.value}`],
							})

							yield* socket
								.setAttachment(SocketSeat, { seat: seat.value, hash: credential.hash })
								.pipe(Effect.orDie)

							// Saved once the new socket is there to count as connected. Every seat sees the
							// seat back, and any room move made on the way.
							if (joined.room !== read.room) {
								yield* save(joined.room)
								yield* showPassed(joined.passed)
								yield* broadcast
							} else yield* sendView(socket)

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
							yield* showPassed(caught.passed)
							yield* broadcast
						}

						yield* reject(socket, Option.some(command.id), outcome.failure)

						// The broadcast already closed an absent seat's sockets; this covers one it missed.
						if (outcome.failure.kind === "absent") yield* closeInactive(socket)

						return
					}

					yield* save(outcome.success)

					// Room moves made first are versions of their own, which the seat's move came after.
					if (caught.moves.length > 0) yield* showPassed([...caught.passed, caught.room])

					// A removed seat's sockets close before anyone sees the new lobby, so none of
					// them can receive a later frame; `sendView` would refuse them anyway.
					if (command.kind === "remove") yield* closeSeat(command.seat, removedClose)

					// The caller's View goes before its Accepted. On loopback the reverse order left
					// the larger View waiting about 40 ms behind the small Accepted frame (TCP
					// delayed ACK), which delayed the caller's own update. Clients accept either order.
					yield* sendView(socket)
					yield* send(socket, { kind: "accepted", id: command.id })

					// Without a new version only the seat's own view changed, and the others are not told of it.
					const isPrivate = outcome.success.version === read.room.version

					for (const other of yield* state.getWebSockets()) {
						if (other.ws === socket.ws) continue
						const seated = yield* other.getAttachment(SocketSeat).pipe(Effect.option)

						if (!isPrivate || Option.exists(seated, held => held.seat === attachment.value.seat))
							yield* sendView(other)
					}
				}, atomic),

				/**
				 * Makes every room move that is due: an expired decision, or the bot's next
				 * move for a seat it plays. Each run reads the stored room after the
				 * pause, so a seat's move that arrived in between is already applied, and
				 * runs alone like any other event. A room nobody has been connected to for
				 * an hour is deleted instead.
				 */
				alarm: () =>
					atomic(
						Effect.gen(function* () {
							const read = yield* load

							if (read.kind !== "ready") return
							const { room } = read

							if (Option.isNone(room.emptySince)) return yield* proceed(room)
							const now = yield* Clock.currentTimeMillis

							// A connection always ends the pause before this runs. Should one be open
							// anyway, the room goes on for it rather than being deleted.
							if (yield* attended(room)) return yield* save(resume({ room, now }))

							if (Option.exists(wakeOf({ room, rules }), at => at > now))
								return yield* syncAlarm(room)

							yield* erase
						}),
					),

				webSocketClose: (socket: Cloudflare.WebSocket) => atomic(ended(socket, 1000, "closed")),

				/** The connection dropped without a close. */
				webSocketError: (socket: Cloudflare.WebSocket) =>
					atomic(ended(socket, 1011, "connection error")),
			}
		}),
)

export default class GameRoom extends Cloudflare.DurableObject<GameRoom>()(
	"GameRoom",
	gameRoom.pipe(Effect.provide(cryptoLayer)),
) {}
