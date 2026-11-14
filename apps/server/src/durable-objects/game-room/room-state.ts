// oxlint-disable effecttsgo/unstable-api-usage -- Mac.timingSafeEqual lives in the unstable effect/crypto module in effect 4.1.4.
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	Game,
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
	type Rejection,
	type RoomRefusal,
	RoomVersion,
	type RoomView,
} from "@settle/protocol"
import { Array, Clock, Context, Duration, Effect, Option, Result, Schema } from "effect"
import { Mac } from "effect/crypto"

/** Lowercase hex SHA-256 of a seat secret. The room never stores the secret itself. */
export const SecretHash = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

export type SecretHash = typeof SecretHash.Type

/** Epoch milliseconds read from the room's clock. */
export const Millis = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

export const SeatCredential = Schema.Struct({
	seat: SeatId,
	hash: SecretHash,
	/** When this hash took the seat, by the room's clock. */
	claimedAt: Millis,
	/** True once the room has accepted a socket for this seat. It is never cleared. */
	connected: Schema.Boolean,
})

export type SeatCredential = typeof SeatCredential.Type

/** The credential layout of stored record version 1, before seats could be reclaimed. */
const LegacyCredential = Schema.Struct({ seat: SeatId, hash: SecretHash })

const utf8 = new TextEncoder()

/** Compares two stored seat hashes in constant time. */
const sameHash = (left: SecretHash, right: SecretHash) =>
	Mac.timingSafeEqual(utf8.encode(left), utf8.encode(right))

const uniqueSeats = <C extends { readonly seat: SeatId; readonly hash: SecretHash }>() =>
	Schema.makeFilter(
		(seats: readonly C[]) =>
			Array.dedupe(Array.map(seats, seat => seat.seat)).length === seats.length &&
			Array.dedupe(Array.map(seats, seat => seat.hash)).length === seats.length,
	)

const Credentials = Schema.Array(SeatCredential).check(
	Schema.isBetweenLength(1, 4),
	uniqueSeats<SeatCredential>(),
)

const LegacyCredentials = Schema.Array(LegacyCredential).check(
	Schema.isBetweenLength(1, 4),
	uniqueSeats<typeof LegacyCredential.Type>(),
)

const lobbyFields = { kind: Schema.Literal("lobby"), version: RoomVersion, board: Board }

const placingFields = { kind: Schema.Literal("placing"), version: RoomVersion, setup: Setup }

const playingFields = { kind: Schema.Literal("playing"), version: RoomVersion, game: Game }

export const Lobby = Schema.Struct({ ...lobbyFields, seats: Credentials })

export const Placing = Schema.Struct({ ...placingFields, seats: Credentials })

export const Playing = Schema.Struct({ ...playingFields, seats: Credentials })

/** The whole authoritative room. Only `viewFor` turns it into something a socket may receive. */
export const RoomState = Schema.Union([Lobby, Placing, Playing])

export type RoomState = typeof RoomState.Type

/** A room as stored by record version 1. It reads, and is migrated, but is never written. */
const LegacyRoomState = Schema.Union([
	Schema.Struct({ ...lobbyFields, seats: LegacyCredentials }),
	Schema.Struct({ ...placingFields, seats: LegacyCredentials }),
	Schema.Struct({ ...playingFields, seats: LegacyCredentials }),
])

/** Version of the stored record layout this room writes. */
export const storedRoomVersion = 2

/** The older layout this room still reads. Any other tag fails closed. */
export const legacyRoomVersion = 1

/** Storage codec. One encoded, version-tagged `RoomState` is written per accepted transition. */
export const StoredRoom = Schema.fromJsonString(
	Schema.toCodecJson(
		Schema.Union([
			Schema.Struct({ schema: Schema.Literal(storedRoomVersion), room: RoomState }),
			Schema.Struct({ schema: Schema.Literal(legacyRoomVersion), room: LegacyRoomState }),
		]),
	),
)

/**
 * A version 1 room predates reclamation and records no connections. Every
 * seat it holds counts as connected, so nothing already seated can be
 * reclaimed after the upgrade.
 */
const migrate = (stored: typeof StoredRoom.Type): RoomState =>
	stored.schema === storedRoomVersion
		? stored.room
		: {
				...stored.room,
				seats: Array.map(stored.room.seats, ({ seat, hash }) => ({
					seat,
					hash,
					claimedAt: 0,
					connected: true,
				})),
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
				Effect.map((stored): StoredRead => ({ kind: "ready", room: migrate(stored) })),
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

/**
 * How long a claimed seat may go without a socket before another claim may
 * take it. A claim whose reply is lost leaves its browser without the cookie,
 * so the seat would otherwise stay taken by nobody.
 */
export const reclaimAfter = Duration.seconds(30)

export const createRoom = ({
	board,
	hash,
	now,
}: {
	readonly board: Board
	readonly hash: SecretHash
	readonly now: number
}): RoomState => ({
	kind: "lobby",
	version: 0,
	board,
	seats: [{ seat: host, hash, claimedAt: now, connected: false }],
})

/**
 * True when a lobby seat was claimed more than {@link reclaimAfter} ago and
 * the room has never accepted a socket for it. The host's seat never is, and
 * no seat is once the game has started.
 */
export const reclaimable = ({
	room,
	credential,
	now,
}: {
	readonly room: RoomState
	readonly credential: SeatCredential
	readonly now: number
}) =>
	room.kind === "lobby" &&
	credential.seat !== host &&
	!credential.connected &&
	now - credential.claimedAt > Duration.toMillis(reclaimAfter)

/**
 * Claims the lowest free seat for a new secret, unless the caller already
 * holds a seat in this room. The room assigns the seat itself, whatever seat
 * the request names, so the claimed roster is always A, A–B, A–C, or A–D and
 * can never hold a gap that blocks the start. One browser holds one seat per
 * room: a request carrying any valid seat cookie gets that seat back and no
 * new secret. Stale or foreign cookies do not count as held. A reclaimable
 * seat counts as free: the new secret replaces its hash, so the old cookie
 * then holds nothing.
 */
export const claimSeat = ({
	room,
	hash,
	held,
	now,
}: {
	readonly room: RoomState
	readonly hash: SecretHash
	readonly held: ReadonlyArray<SecretHash>
	readonly now: number
}): Result.Result<
	{ readonly room: RoomState; readonly seat: SeatId; readonly fresh: boolean },
	RoomRefusal
> => {
	const holding = heldSeat({ room, held })

	if (Result.isFailure(holding)) return Result.fail(holding.failure)

	if (Option.isSome(holding.success))
		return Result.succeed({ room, seat: holding.success.value, fresh: false })

	if (room.kind !== "lobby") return Result.fail({ kind: "started" })

	const free = Array.findFirst(roster, seat =>
		Option.match(
			Array.findFirst(room.seats, claimed => claimed.seat === seat),
			{
				onNone: () => true,
				onSome: credential => reclaimable({ room, credential, now }),
			},
		),
	)

	if (Option.isNone(free) || Array.some(room.seats, claimed => sameHash(claimed.hash, hash)))
		return Result.fail({ kind: "seat-taken" })

	const credential: SeatCredential = { seat: free.value, hash, claimedAt: now, connected: false }

	return Result.succeed({
		room: {
			...room,
			version: next(room.version),
			seats: Array.some(room.seats, claimed => claimed.seat === free.value)
				? Array.map(room.seats, claimed => (claimed.seat === free.value ? credential : claimed))
				: [...room.seats, credential],
		},
		seat: free.value,
		fresh: true,
	})
}

/** {@link claimSeat} at the current time on the room's own clock. */
export const claimNow = (claim: Omit<Parameters<typeof claimSeat>[0], "now">) =>
	Effect.map(Clock.currentTimeMillis, now => claimSeat({ ...claim, now }))

/**
 * Records that the room accepted a socket for `seat`. Returns the room to
 * store, or nothing when the seat was already marked, so a reconnect writes
 * nothing. The view and version do not change.
 */
export const markConnected = ({
	room,
	seat,
}: {
	readonly room: RoomState
	readonly seat: SeatId
}): Option.Option<RoomState> =>
	Array.some(room.seats, claimed => claimed.seat === seat && !claimed.connected)
		? Option.some({
				...room,
				seats: Array.map(room.seats, claimed =>
					claimed.seat === seat ? { ...claimed, connected: true } : claimed,
				),
			})
		: Option.none()

export const seatOf = ({
	room,
	hash,
}: {
	readonly room: RoomState
	readonly hash: SecretHash
}): Option.Option<SeatId> =>
	Option.map(
		Array.findFirst(room.seats, claimed => sameHash(claimed.hash, hash)),
		claimed => claimed.seat,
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
		const claimed = Array.map(room.seats, credential => credential.seat)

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
			seats: room.seats,
			setup: createSetup({ board: room.board, seatCount: seatCount.value, generation: 0 }),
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
				Result.succeed({ kind: "playing", version: next(room.version), seats: room.seats, game }),
		})
	}

	if (attempt.expected.seat !== seat) return Result.fail({ kind: "wrong-seat" })

	if (room.kind !== "playing") return Result.fail({ kind: "wrong-phase" })
	const result = attemptTurn({ game: room.game, attempt })

	if (result.kind === "rejected") return Result.fail({ kind: "turn", reason: result.reason })

	return Result.succeed({ ...room, version: next(room.version), game: result.game })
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
			}
	}
}
