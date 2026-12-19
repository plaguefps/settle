// oxlint-disable effecttsgo/unstable-api-usage -- Mac.timingSafeEqual lives in the unstable effect/crypto module in effect 4.2.1.
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	Game,
	GameRevision,
	projectDraw,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveDevelopmentDeck,
	resolveRoll,
	resolveTheft,
	SeatId,
	Setup,
	SetupAttempt,
	standardDeck,
	startGame,
	TheftIndex,
	type Dice,
	type TurnResult,
} from "@settle/game-engine"
import { Board } from "@settle/game-model"
import {
	type ClientMessage,
	LastAction,
	Millis,
	type Rejection,
	type RoomRefusal,
	RoomVersion,
	type RoomView,
} from "@settle/protocol"
import { Array, Context, Effect, Option, Result, Schema } from "effect"
import { Mac } from "effect/crypto"
import {
	absentOf,
	botsOf,
	idleClock,
	LegacyRoomClock,
	mainOf,
	RoomClock,
	withAbsent,
} from "./clock"

/** Lowercase hex SHA-256 of a seat secret. The room never stores the secret itself. */
export const SecretHash = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

export type SecretHash = typeof SecretHash.Type

/**
 * A seat a player claimed, with the only hash its cookie matches. Records
 * written before bots could hold a seat have no `kind`; every seat in them is
 * a player's. `overBot` is true when the player took the seat from a bot, which
 * takes it back if the host removes them; records without it hold no such seat.
 */
export const PlayerSeat = Schema.Struct({
	kind: Schema.Literal("player").pipe(Schema.withDecodingDefaultKey(Effect.succeed("player"))),
	seat: SeatId,
	hash: SecretHash,
	overBot: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

export type PlayerSeat = typeof PlayerSeat.Type

/** A seat a bot holds. It has no credential, so no request or socket holds it until a player takes it. */
export const BotSeat = Schema.Struct({ kind: Schema.Literal("bot"), seat: SeatId })

/** Who holds a taken seat: a player or a bot. */
export const Occupant = Schema.Union([PlayerSeat, BotSeat])

export type Occupant = typeof Occupant.Type

/**
 * The only per-socket state: the seat and the credential hash the socket was
 * accepted with. It survives hibernation and stays far below the 16 KiB limit.
 * A socket whose attachment does not decode, such as one accepted before the
 * hash was recorded, is closed as seatless and never trusted.
 */
export const SocketSeat = Schema.Struct({ seat: SeatId, hash: SecretHash })

const utf8 = new TextEncoder()

/** Compares two stored seat hashes in constant time. */
const sameHash = (left: SecretHash, right: SecretHash) =>
	Mac.timingSafeEqual(utf8.encode(left), utf8.encode(right))

const isPlayer = (occupant: Occupant): occupant is PlayerSeat => occupant.kind === "player"

const Seats = Schema.Array(Occupant).check(
	Schema.isBetweenLength(1, 4),
	Schema.makeFilter((seats: readonly Occupant[]) => {
		const hashes = Array.map(Array.filter(seats, isPlayer), player => player.hash)

		return (
			Array.dedupe(Array.map(seats, occupant => occupant.seat)).length === seats.length &&
			Array.dedupe(hashes).length === hashes.length
		)
	}),
)

/**
 * When the last player's connection ended; none while a player is connected.
 * Every phase stores it. While it is set the room is paused, and an hour after
 * it the room is deleted. Rooms stored before it load as if somebody were
 * connected.
 */
const EmptySince = Schema.Option(Millis).pipe(Schema.withDecodingDefaultKey(Effect.succeedNone))

export const Lobby = Schema.Struct({
	kind: Schema.Literal("lobby"),
	version: RoomVersion,
	emptySince: EmptySince,
	board: Board,
	seats: Seats,
})

/**
 * Player seats whose turn clock ran out. The bot plays every decision they owe at
 * its pace until the player joins again. Public: every view lists them.
 */
export const Absent = Schema.Array(SeatId).check(
	Schema.makeFilter((seats: readonly SeatId[]) => Array.dedupe(seats).length === seats.length),
)

const placingFields = {
	kind: Schema.Literal("placing"),
	version: RoomVersion,
	emptySince: EmptySince,
	seats: Seats,
	setup: Setup,
}

export const Placing = Schema.Struct({ ...placingFields, clock: RoomClock, absent: Absent })

const playingFields = {
	kind: Schema.Literal("playing"),
	version: RoomVersion,
	emptySince: EmptySince,
	seats: Seats,
	game: Game,
}

export const Playing = Schema.Struct({
	...playingFields,
	action: Schema.Option(LastAction),
	clock: RoomClock,
	absent: Absent,
})

/** The whole authoritative room. Only `viewFor` turns it into something a socket may receive. */
export const RoomState = Schema.Union([Lobby, Placing, Playing])

export type RoomState = typeof RoomState.Type

/**
 * Version of the stored record layout written now. Layouts 1 to 4 still read;
 * any other tag fails closed.
 */
export const storedRoomVersion = 5

/** A room in JSON form. */
const RoomJson = Schema.toCodecJson(RoomState)

/** Storage codec. One encoded, version-tagged `RoomState` is written per accepted transition. */
export const StoredRoom = Schema.fromJsonString(
	Schema.Struct({ schema: Schema.Literal(storedRoomVersion), room: RoomJson }),
)

/** An older record: its layout tag and its room, still in encoded form. */
const StoredLegacy = Schema.fromJsonString(
	Schema.Struct({ schema: Schema.Literals([1, 2, 3, 4]), room: Schema.Json }),
)

/**
 * Layouts 1 and 2 stored a seven's discards as an ordered queue: the seat to
 * discard now, then the seats after it. Layout 3 stores one discard window
 * that every owing seat discards in at once.
 */
const Rest = [Schema.Record(Schema.String, Schema.Json)] as const

const QueuedDiscards = Schema.StructWithRest(
	Schema.Struct({
		kind: Schema.Literal("playing"),
		game: Schema.StructWithRest(
			Schema.Struct({
				revision: GameRevision,
				progress: Schema.StructWithRest(
					Schema.Struct({
						kind: Schema.Literal("running"),
						activity: Schema.Struct({
							kind: Schema.Literal("discarding"),
							queue: Schema.Struct({ actor: SeatId, remaining: Schema.Array(SeatId) }),
						}),
					}),
					Rest,
				),
			}),
			Rest,
		),
	}),
	Rest,
)

/**
 * Rewrites a queued discard as a window opened at the stored revision. Every
 * seat still in the queue owes, and its old token carried that same revision,
 * so a client holding one keeps a valid discard after the upgrade.
 */
const openQueuedDiscards = (room: Schema.Json): Schema.Json =>
	Option.match(Schema.decodeUnknownOption(QueuedDiscards)(room), {
		onNone: () => room,
		onSome: ({ game, ...rest }) => ({
			...rest,
			game: {
				...game,
				progress: {
					...game.progress,
					activity: {
						kind: "discarding",
						window: {
							opened: game.revision,
							owing: [
								game.progress.activity.queue.actor,
								...game.progress.activity.queue.remaining,
							],
						},
					},
				},
			},
		}),
	})

/** Layouts 1 to 3 predate clocks, and their last action has no `auto` flag. */
const { auto: _auto, ...legacyActionFields } = LastAction.fields

const LegacyPlacing = Schema.Struct(placingFields)

/** Layout 4 holds every field layout 5 does except absent seats and the stand-in clock. */
const LayoutFourRoom = Schema.toCodecJson(
	Schema.Union([
		Lobby,
		Schema.Struct({ ...placingFields, clock: LegacyRoomClock }),
		Schema.Struct({ ...playingFields, action: Schema.Option(LastAction), clock: LegacyRoomClock }),
	]),
)

/** A layout 4 room loads with no seat absent and no stand-in due. */
const upgradeFour = (room: typeof LayoutFourRoom.Type): RoomState =>
	room.kind === "lobby"
		? room
		: { ...room, clock: { ...room.clock, standIn: Option.none() }, absent: [] }

/** Layouts 2 and 3 hold every field layout 4 does except the clocks and `auto`. */
const LayoutTwoRoom = Schema.toCodecJson(
	Schema.Union([
		Lobby,
		LegacyPlacing,
		Schema.Struct({
			...playingFields,
			action: Schema.Option(Schema.Struct(legacyActionFields)),
		}),
	]),
)

/** Layout 1 predates `action`; its playing rooms load with no last action. */
const LayoutOneRoom = Schema.toCodecJson(
	Schema.Union([Lobby, LegacyPlacing, Schema.Struct(playingFields)]),
)

const LegacyRoom = Schema.Union([LayoutTwoRoom, LayoutOneRoom])

type LegacyRoom = typeof LegacyRoom.Type

/**
 * An older room with idle clocks and every recorded move marked as a seat's
 * own. The room arms fresh clocks for it when it loads.
 */
const upgradeLegacy = (room: LegacyRoom): RoomState => {
	switch (room.kind) {
		case "lobby":
			return room
		case "placing":
			return { ...room, clock: idleClock, absent: [] }
		case "playing":
			return {
				...room,
				action:
					"action" in room
						? Option.map(room.action, action => ({ ...action, auto: false }))
						: Option.none(),
				clock: idleClock,
				absent: [],
			}
	}
}

/** What a room finds in storage. `unavailable` covers a record it cannot read or a version it does not know. */
export type StoredRead =
	| { readonly kind: "missing" }
	| { readonly kind: "ready"; readonly room: RoomState }
	| { readonly kind: "unavailable" }

export const readStored = (raw: Option.Option<string>): Effect.Effect<StoredRead> =>
	Option.match(raw, {
		onNone: () => Effect.succeed<StoredRead>({ kind: "missing" }),
		onSome: text =>
			Schema.decodeEffect(StoredRoom)(text).pipe(
				Effect.map(stored => stored.room),
				Effect.catch(() =>
					Schema.decodeEffect(StoredLegacy)(text).pipe(
						Effect.flatMap(({ schema, room }) => {
							if (schema === 4)
								return Effect.map(Schema.decodeEffect(LayoutFourRoom)(room), upgradeFour)

							return Effect.map(
								schema === 1
									? Schema.decodeEffect(LayoutOneRoom)(openQueuedDiscards(room))
									: Schema.decodeEffect(LayoutTwoRoom)(openQueuedDiscards(room)),
								upgradeLegacy,
							)
						}),
					),
				),
				Effect.map((room): StoredRead => ({ kind: "ready", room })),
				Effect.orElseSucceed((): StoredRead => ({ kind: "unavailable" })),
			),
	})

export const writeStored = (room: RoomState) =>
	// A decoded RoomState always re-encodes; failure here is an engine defect.
	Schema.encodeEffect(StoredRoom)({ schema: storedRoomVersion, room }).pipe(Effect.orDie)

/** Seat A creates the room and is the only seat that may start it. */
export const host: SeatId = "A"

const roster = ["A", "B", "C", "D"] as const satisfies readonly SeatId[]

const next = (version: RoomVersion) => version + 1

export const createRoom = ({
	board,
	hash,
}: {
	readonly board: Board
	readonly hash: SecretHash
}): RoomState => ({
	kind: "lobby",
	version: 0,
	emptySince: Option.none(),
	board,
	seats: [{ kind: "player", seat: host, hash, overBot: false }],
})

/** The seats players hold. Only these have a credential. */
export const playersOf = (room: RoomState): ReadonlyArray<PlayerSeat> =>
	Array.filter(room.seats, isPlayer)

/**
 * `room` with `occupant` in its seat in place of whoever held it. Everything in
 * the seat stays. Only a lobby counts it as a new version; see {@link claimSeat}.
 */
const reseated = (room: RoomState, occupant: Occupant): RoomState => ({
	...room,
	version: room.kind === "lobby" ? next(room.version) : room.version,
	seats: Array.map(room.seats, held => (held.seat === occupant.seat ? occupant : held)),
})

/** The free seat the next player or bot takes. */
const lowestFreeSeat = (room: RoomState): Option.Option<SeatId> =>
	Array.findFirst(roster, seat => !Array.some(room.seats, taken => taken.seat === seat))

/** Whether `room`'s game is won. Nobody joins, and nothing is removed, any more. */
const isOver = (room: RoomState) => room.kind !== "lobby" && Option.isNone(mainOf(room))

/**
 * Claims a seat for a new secret, unless the caller already holds a seat in
 * this room. In a lobby that is the lowest free seat. With none free, or in a
 * running game, it is the lowest seat a bot holds, with everything in it, but
 * never the seat whose turn or placement it is: that bot is in the middle of
 * its moves. A player is never replaced, present or absent.
 *
 * The room assigns the seat itself, whatever seat the request names, so the
 * claimed roster is always A, A–B, A–C, or A–D and can never hold a gap that
 * blocks the start. One browser holds one seat per room: a request carrying any
 * valid seat cookie gets that seat back and no new secret. Stale or foreign
 * cookies do not count as held.
 *
 * Taking a bot's seat in a game keeps the version, as joining again after an
 * absence does: the game itself did not change.
 */
export const claimSeat = ({
	room,
	hash,
	held,
}: {
	readonly room: RoomState
	readonly hash: SecretHash
	readonly held: ReadonlyArray<SecretHash>
}): Result.Result<
	{ readonly room: RoomState; readonly seat: SeatId; readonly fresh: boolean },
	RoomRefusal
> => {
	const holding = heldSeat({ room, held })

	if (Result.isFailure(holding)) return Result.fail(holding.failure)

	if (Option.isSome(holding.success))
		return Result.succeed({ room, seat: holding.success.value, fresh: false })

	const closed = Result.fail<RoomRefusal>({
		kind: room.kind === "lobby" ? "seat-taken" : "started",
	})

	if (isOver(room) || Array.some(playersOf(room), player => sameHash(player.hash, hash)))
		return closed

	if (room.kind === "lobby") {
		const free = lowestFreeSeat(room)

		if (Option.isSome(free))
			return Result.succeed({
				room: {
					...room,
					version: next(room.version),
					seats: [...room.seats, { kind: "player", seat: free.value, hash, overBot: false }],
				},
				seat: free.value,
				fresh: true,
			})
	}

	const bots = botsOf(room)
	const acting = Option.map(mainOf(room), ({ seat }) => seat)
	const replaced = Array.findFirst(bots, seat => !Option.contains(acting, seat))

	if (Option.isNone(replaced))
		return Array.isReadonlyArrayNonEmpty(bots) ? Result.fail({ kind: "bot-turn" }) : closed

	return Result.succeed({
		room: reseated(room, { kind: "player", seat: replaced.value, hash, overBot: true }),
		seat: replaced.value,
		fresh: true,
	})
}

/**
 * True while `hash` is still the credential stored for `seat`. A socket
 * carries the hash it was accepted with; once the host removes the seat, or
 * the seat is claimed again by someone else, its sockets hold nothing.
 */
export const holds = ({
	room,
	seat,
	hash,
}: {
	readonly room: RoomState
	readonly seat: SeatId
	readonly hash: SecretHash
}) => Array.some(playersOf(room), player => player.seat === seat && sameHash(player.hash, hash))

/**
 * What the room does with a socket before it sends anything: `view` sends
 * the seat its view, `removed` closes a socket whose seat the host removed or
 * another credential holds, and `inactive` closes an absent seat's socket.
 */
export const socketFate = ({
	room,
	seat,
	hash,
}: {
	readonly room: RoomState
	readonly seat: SeatId
	readonly hash: SecretHash
}): "view" | "removed" | "inactive" =>
	!holds({ room, seat, hash }) ? "removed" : absentOf(room).includes(seat) ? "inactive" : "view"

export const seatOf = ({
	room,
	hash,
}: {
	readonly room: RoomState
	readonly hash: SecretHash
}): Option.Option<SeatId> =>
	Option.map(
		Array.findFirst(playersOf(room), player => sameHash(player.hash, hash)),
		player => player.seat,
	)

/**
 * The seat in this room that `held` belongs to. A request may carry several
 * seat cookies; ones that match no seat are ignored. Cookies matching two
 * different seats are refused, so a cookie planted on a longer path cannot
 * steer a browser into another seat.
 */
export const heldSeat = ({
	room,
	held,
}: {
	readonly room: RoomState
	readonly held: ReadonlyArray<SecretHash>
}): Result.Result<Option.Option<SeatId>, { readonly kind: "ambiguous-seat" }> => {
	const seats = Array.dedupe(Array.getSomes(Array.map(held, hash => seatOf({ room, hash }))))

	return seats.length > 1
		? Result.fail({ kind: "ambiguous-seat" })
		: Result.succeed(Array.head(seats))
}

const isSetupAttempt = Schema.is(SetupAttempt)

/**
 * Applies one decoded client message from `seat`. Every attempt that names a
 * seat other than the caller's is rejected before the engine sees it. Accepted
 * results may hold a pending draw; `settle` resolves it before anything is
 * stored or sent.
 */
export const step = ({
	room,
	seat,
	message,
}: {
	readonly room: RoomState
	readonly seat: SeatId
	readonly message: ClientMessage
}): Result.Result<RoomState, Rejection> => {
	if (message.kind === "start") {
		if (room.kind !== "lobby") return Result.fail({ kind: "wrong-phase" })

		if (seat !== host) return Result.fail({ kind: "not-host" })
		const claimed = Array.map(room.seats, occupant => occupant.seat)

		const seated = (seatCount: 3 | 4) =>
			claimed.length === seatCount &&
			Array.every(roster.slice(0, seatCount), expected => claimed.includes(expected))

		const seatCount = seated(3)
			? Option.some(3 as const)
			: seated(4)
				? Option.some(4 as const)
				: Option.none()

		if (Option.isNone(seatCount)) return Result.fail({ kind: "roster" })

		return Result.succeed({
			kind: "placing",
			version: next(room.version),
			emptySince: room.emptySince,
			seats: room.seats,
			setup: createSetup({ board: room.board, seatCount: seatCount.value, generation: 0 }),
			clock: idleClock,
			absent: [],
		})
	}

	if (message.kind === "add-bot") {
		if (room.kind !== "lobby") return Result.fail({ kind: "wrong-phase" })

		if (seat !== host) return Result.fail({ kind: "not-host" })

		return Option.match(lowestFreeSeat(room), {
			onNone: () => Result.fail({ kind: "full" }),
			onSome: free =>
				Result.succeed({
					...room,
					version: next(room.version),
					seats: [...room.seats, { kind: "bot", seat: free }],
				}),
		})
	}

	if (message.kind === "remove") {
		if (isOver(room)) return Result.fail({ kind: "wrong-phase" })

		if (seat !== host) return Result.fail({ kind: "not-host" })

		// The bot takes back the seat a player took from it, and no longer stands in for them.
		if (Array.some(playersOf(room), player => player.seat === message.seat && player.overBot))
			return Result.succeed(
				withAbsent({
					room: reseated(room, { kind: "bot", seat: message.seat }),
					absent: Array.filter(absentOf(room), absent => absent !== message.seat),
				}),
			)

		if (
			room.kind !== "lobby" ||
			message.seat === host ||
			!Array.some(room.seats, claimed => claimed.seat === message.seat)
		)
			return Result.fail({ kind: "not-removable" })

		return Result.succeed({
			...room,
			version: next(room.version),
			seats: Array.filter(room.seats, claimed => claimed.seat !== message.seat),
		})
	}

	const { attempt } = message

	if (isSetupAttempt(attempt)) {
		if (attempt.seat !== seat) return Result.fail({ kind: "wrong-seat" })

		if (room.kind !== "placing") return Result.fail({ kind: "wrong-phase" })
		const placed = attemptPlacement({ setup: room.setup, attempt })

		if (placed.kind === "rejected") return Result.fail({ kind: "setup", reason: placed.reason })

		if (projectSetup(placed.setup).progress.kind !== "complete")
			return Result.succeed({ ...room, version: next(room.version), setup: placed.setup })

		return Result.match(startGame({ setup: placed.setup }), {
			// A complete setup always starts; the engine reports nothing else.
			onFailure: () => Result.fail({ kind: "wrong-phase" }),
			onSuccess: game =>
				Result.succeed({
					kind: "playing",
					version: next(room.version),
					emptySince: room.emptySince,
					seats: room.seats,
					game,
					action: Option.none(),
					clock: room.clock,
					absent: room.absent,
				}),
		})
	}

	if (attempt.expected.seat !== seat) return Result.fail({ kind: "wrong-seat" })

	if (room.kind !== "playing") return Result.fail({ kind: "wrong-phase" })
	const result = attemptTurn({ game: room.game, attempt })

	if (result.kind === "rejected") return Result.fail({ kind: "turn", reason: result.reason })

	return Result.succeed({
		...room,
		version: next(room.version),
		game: result.game,
		// A seat's own move. The room marks the moves it makes for a player itself.
		action: Option.some({ seat, kind: attempt.kind, auto: false }),
	})
}

/** Uniform server randomness. `below(bound)` returns an integer in `[0, bound)`. */
export class Entropy extends Context.Service<
	Entropy,
	{ readonly below: (bound: number) => Effect.Effect<number> }
>()("@settle/server/durable-objects/game-room/room-state/Entropy") {}

const faces = [1, 2, 3, 4, 5, 6] as const

const die = Effect.fn(function* () {
	const { below } = yield* Entropy

	const face = yield* below(faces.length)

	// `below(6)` is within the six faces.
	return Option.getOrThrow(Array.get(faces, face))
})

const shuffled = Effect.fn(function* () {
	const { below } = yield* Entropy
	const deck = [...standardDeck()]

	for (let index = deck.length - 1; index > 0; index--) {
		const swap = yield* below(index + 1)

		// Both indices are within the deck.
		const [left, right] = [
			Option.getOrThrow(Array.get(deck, index)),
			Option.getOrThrow(Array.get(deck, swap)),
		]

		deck[index] = right
		deck[swap] = left
	}

	return deck
})

const drawOnce = Effect.fn(function* (game: Game) {
	const draw = projectDraw({ game })

	if (Option.isNone(draw)) return Option.none<Game>()
	const pending = draw.value
	let result: TurnResult

	switch (pending.kind) {
		case "deck-pending":
			result = resolveDevelopmentDeck({ game, request: pending.request, deck: yield* shuffled() })
			break
		case "roll-pending": {
			const dice: Dice = [yield* die(), yield* die()]
			result = resolveRoll({ game, request: pending.request, dice })
			break
		}

		case "theft-pending": {
			const { below } = yield* Entropy
			const index = yield* below(pending.request.cardCount)
			result = resolveTheft({ game, request: pending.request, cardIndex: TheftIndex.make(index) })
			break
		}

		default:
			// The room resolves every draw it starts, so a failed draw is never stored.
			return yield* Effect.die(new Error(`Unexpected draw state ${pending.kind}`))
	}

	// A draw built from the pending request always completes.
	if (result.kind === "rejected") return yield* Effect.die(new Error(result.reason.kind))

	return Option.some(result.game)
})

/**
 * Resolves every pending draw inside the current event, so no pending or
 * failed entropy state is ever stored or sent.
 */
export const settle = Effect.fn(function* (room: RoomState) {
	if (room.kind !== "playing") return room
	let { game } = room

	for (;;) {
		const resolved = yield* drawOnce(game)

		if (Option.isNone(resolved)) return { ...room, game }
		game = resolved.value
	}
})

/** Projects the room for one seat. This is the only source of `View` content. */
export const viewFor = ({
	room,
	viewer,
}: {
	readonly room: RoomState
	readonly viewer: SeatId
}): RoomView => {
	switch (room.kind) {
		case "lobby":
			return {
				kind: "lobby",
				viewer,
				host,
				board: room.board,
				seats: Array.map(roster, id => ({
					id,
					claimed: Array.some(room.seats, claimed => claimed.seat === id),
				})),
			}
		case "placing":
			return {
				kind: "placing",
				viewer,
				board: room.setup.board,
				view: projectPlacement({ setup: room.setup, viewer }),
			}
		case "playing":
			return {
				kind: "playing",
				viewer,
				board: room.game.board,
				view: projectFor({ game: room.game, viewer }),
				action: room.action,
			}
	}
}
