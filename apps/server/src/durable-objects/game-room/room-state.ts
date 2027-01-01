// oxlint-disable effecttsgo/unstable-api-usage -- Mac.timingSafeEqual lives in the unstable effect/crypto module in effect 4.2.3.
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
	withFirst,
	withRules,
	type Dice,
	type GameRules,
	type TradeTerms,
	type TurnAttempt,
	type TurnResult,
} from "@settle/game-engine"
import { Board, type Resource } from "@settle/game-model"
import {
	SeatColor,
	SeatColors,
	standardColors,
	chosenPart,
	type ClientMessage,
	LastAction,
	Millis,
	type Rejection,
	type RoomRefusal,
	RoomCode,
	RoomSettings,
	RoomVersion,
	type RoomStage,
	type SeatProfile,
	standardSettings,
} from "@settle/protocol"
import {
	Array,
	Context,
	Effect,
	Number as Num,
	Option,
	Record,
	Result,
	Schema,
	String as Str,
} from "effect"
import { Mac } from "effect/crypto"
import { renumbered } from "../../auth/guest-name"
import { avatarKey, Profile, Sender } from "../../auth/profile"
import { absentOf, blockedBy, idleClock, LegacyRoomClock, openOffer, RoomClock } from "./clock"

/** Uniform server randomness service interface. */
export type EntropyService = {
	readonly below: (bound: number) => Effect.Effect<number>
}

type SocketCredential = {
	readonly room: RoomState
	readonly seat: SeatId
	readonly hash: SecretHash
}

/** Lowercase hex SHA-256 of a seat secret. The room never stores the secret itself. */
export const SecretHash = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

export type SecretHash = typeof SecretHash.Type

/**
 * A seat a player claimed, with the only hash its cookie matches. Records
 * written before bots could hold a seat have no `kind`; every seat in them is
 * a player's. Nor do records from before players could sign in have a `profile`,
 * or those from before an account was held to one seat an `account`, or those
 * from before a player could block trades a `blocked`.
 */
export const PlayerSeat = Schema.Struct({
	kind: Schema.Literal("player").pipe(Schema.withDecodingDefaultKey(Effect.succeed("player"))),
	seat: SeatId,
	hash: SecretHash,
	/** The id of the player's account, or none for a guest. It is in no view. */
	account: Schema.Option(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeedNone)),
	/** How the player shows, set as they sat down, or by a guest in the lobby since. None in records from before guests had names. */
	profile: Schema.Option(Profile).pipe(Schema.withDecodingDefaultKey(Effect.succeedNone)),
	/** The seats whose trade offers the room declines for this player. Only their own view tells. */
	blocked: Schema.Array(SeatId).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})

export type PlayerSeat = typeof PlayerSeat.Type

/** A seat the host gave to a bot. It has no credential, so no request or socket can ever hold it. */
export const BotSeat = Schema.Struct({ kind: Schema.Literal("bot"), seat: SeatId })

/** Who holds a taken seat for the whole game: a player or a bot. */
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

/** What the host chose. Rooms stored before the host could choose have the usual settings. */
const Settings = RoomSettings.pipe(Schema.withDecodingDefaultKey(Effect.succeed(standardSettings)))

/** The color of each seat, drawn as the room is created. Rooms stored before it was drawn have the usual ones. */
const Colors = SeatColors.pipe(Schema.withDecodingDefaultKey(Effect.succeed(standardColors)))

export const Lobby = Schema.Struct({
	kind: Schema.Literal("lobby"),
	version: RoomVersion,
	emptySince: EmptySince,
	settings: Settings,
	colors: Colors,
	board: Board,
	seats: Seats,
})

/**
 * Player seats whose player went idle (`idleTurnLimit`). The bot plays every decision they owe at
 * its pace until the player joins again. Public: every view lists them.
 */
export const Absent = Schema.Array(SeatId).check(
	Schema.makeFilter((seats: readonly SeatId[]) => Array.dedupe(seats).length === seats.length),
)

const placingFields = {
	kind: Schema.Literal("placing"),
	version: RoomVersion,
	emptySince: EmptySince,
	settings: Settings,
	colors: Colors,
	seats: Seats,
	setup: Setup,
}

export const Placing = Schema.Struct({ ...placingFields, clock: RoomClock, absent: Absent })

/** The room the host opened for the next game, once this one is over. */
const Next = Schema.Option(RoomCode).pipe(Schema.withDecodingDefaultKey(Effect.succeedNone))

const playingFields = {
	kind: Schema.Literal("playing"),
	version: RoomVersion,
	emptySince: EmptySince,
	settings: Settings,
	colors: Colors,
	seats: Seats,
	game: Game,
	next: Next,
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
const {
	auto: _auto,
	partner: _partner,
	resource: _resource,
	exchange: _exchange,
	...legacyActionFields
} = LastAction.fields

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
		: { ...room, clock: { ...room.clock, standIn: Option.none(), idle: [] }, absent: [] }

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
						? Option.map(room.action, action => ({
								...action,
								auto: false,
								partner: Option.none(),
								resource: Option.none(),
								exchange: Option.none(),
							}))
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

type CreateRoomInput = {
	readonly board: Board
	readonly colors: SeatColors
	readonly settings: RoomSettings
	readonly hash: SecretHash
	readonly sender: Sender
}

export const createRoom = ({
	board,
	colors,
	settings,
	hash,
	sender,
}: CreateRoomInput): RoomState => ({
	kind: "lobby",
	version: 0,
	emptySince: Option.none(),
	settings,
	colors,
	board,
	seats: [{ kind: "player", seat: host, hash, blocked: [], ...sender }],
})

/** The seats players hold. Only these have a credential. */
export const playersOf = (room: RoomState): ReadonlyArray<PlayerSeat> =>
	Array.filter(room.seats, isPlayer)

/** The players' names and pictures, as every seat sees them. */
export const profilesOf = (room: RoomState): ReadonlyArray<SeatProfile> =>
	Array.flatMap(playersOf(room), ({ seat, account, profile }) =>
		profile.pipe(
			Option.map(({ name, avatar }) => ({
				seat,
				name,
				avatar: Option.map(avatar, avatarKey),
				guest: Option.isNone(account),
			})),
			Option.toArray,
		),
	)

/** What every player but the one in `seat` is called. */
const othersNames = (room: RoomState, seat: SeatId) =>
	Array.flatMap(playersOf(room), player =>
		player.seat === seat
			? []
			: player.profile.pipe(
					Option.map(({ name }) => name),
					Option.toArray,
				),
	)

/** The seat the next player or bot takes. */
const lowestFreeSeat = (room: RoomState): Option.Option<SeatId> =>
	Array.findFirst(roster, seat => !Array.some(room.seats, taken => taken.seat === seat))

type ClaimSeatInput = {
	readonly room: RoomState
	readonly hash: SecretHash
	readonly held: ReadonlyArray<SecretHash>
	readonly sender: Sender
}

type ClaimedSeat = {
	readonly room: RoomState
	readonly seat: SeatId
	readonly fresh: boolean
}

/** The seat whose player signed in to the sender's account. A guest has none. */
const accountSeat = ({ room, sender }: Pick<ClaimSeatInput, "room" | "sender">) =>
	Option.flatMap(sender.account, id =>
		Array.findFirst(playersOf(room), ({ account }) => Option.contains(account, id)),
	)

/**
 * Claims the lowest free seat for a new secret, unless the caller already
 * holds a seat in this room. The room assigns the seat itself, whatever seat
 * the request names, so the claimed roster is always A, A–B, A–C, or A–D and
 * can never hold a gap that blocks the start. One browser holds one seat per
 * room: a request carrying any valid seat cookie gets that seat back and no
 * new secret. Stale or foreign cookies do not count as held.
 *
 * An account holds one seat per room too. From a browser without its cookie, the
 * account takes that seat over, in a running game as well: the new secret
 * replaces the old one, so the browser that had the seat no longer holds it.
 */
export const claimSeat = ({
	room,
	hash,
	held,
	sender,
}: ClaimSeatInput): Result.Result<ClaimedSeat, RoomRefusal> => {
	const holding = heldSeat({ room, held })

	if (Result.isFailure(holding)) return Result.fail(holding.failure)

	if (Option.isSome(holding.success))
		return Result.succeed({ room, seat: holding.success.value, fresh: false })

	const own = accountSeat({ room, sender })

	if (Option.isSome(own))
		return Result.succeed({
			// Nobody's view changes, so neither does the version.
			room: {
				...room,
				seats: Array.map(room.seats, taken =>
					taken === own.value ? { ...own.value, hash } : taken,
				),
			},
			seat: own.value.seat,
			fresh: true,
		})

	if (room.kind !== "lobby") return Result.fail({ kind: "started" })

	const free = lowestFreeSeat(room)

	if (Option.isNone(free) || Array.some(playersOf(room), player => sameHash(player.hash, hash)))
		return Result.fail({ kind: "seat-taken" })

	const profile = Option.isSome(sender.account)
		? sender.profile
		: Option.map(sender.profile, profile => ({
				...profile,
				name: renumbered({ name: profile.name, others: othersNames(room, free.value) }),
			}))

	return Result.succeed({
		room: {
			...room,
			version: next(room.version),
			seats: [
				...room.seats,
				{ kind: "player", seat: free.value, hash, blocked: [], ...sender, profile },
			],
		},
		seat: free.value,
		fresh: true,
	})
}

/**
 * Claims a seat for a player who comes from the finished game with the secret they had there. A page
 * may ask for it by itself, so unlike {@link claimSeat} it never takes the account's seat over.
 */
export const followSeat = ({
	room,
	hash,
	sender,
}: Omit<ClaimSeatInput, "held">): Result.Result<ClaimedSeat, RoomRefusal> =>
	Option.isNone(seatOf({ room, hash })) && Option.isSome(accountSeat({ room, sender }))
		? Result.fail({ kind: "moved" })
		: claimSeat({ room, hash, held: [hash], sender })

/**
 * Answers a tab that asks by itself why its socket fails. It changes nothing: a
 * tab left open on one device must not take the seat back from another.
 */
export const probeSeat = ({
	room,
	held,
	sender,
}: Omit<ClaimSeatInput, "hash">): Result.Result<ClaimedSeat, RoomRefusal> =>
	Result.flatMap(
		heldSeat({ room, held }),
		Option.match({
			onNone: () =>
				Result.fail({
					kind: Option.isSome(accountSeat({ room, sender }))
						? "moved"
						: room.kind === "lobby"
							? "no-seat"
							: "started",
				}),
			onSome: seat => Result.succeed({ room, seat, fresh: false }),
		}),
	)

/**
 * True while `hash` is still the credential stored for `seat`. A socket
 * carries the hash it was accepted with; once the host removes the seat, or
 * another browser claims the seat, its sockets hold nothing.
 */
export const holds = ({ room, seat, hash }: SocketCredential) =>
	Array.some(playersOf(room), player => player.seat === seat && sameHash(player.hash, hash))

/**
 * What the room does with a socket before it sends anything: `view` sends
 * the seat its view, `removed` closes a socket whose seat the host removed or
 * another credential holds, and `inactive` closes an absent seat's socket.
 */
export const socketFate = ({
	room,
	seat,
	hash,
}: SocketCredential): "view" | "removed" | "inactive" =>
	!holds({ room, seat, hash }) ? "removed" : absentOf(room).includes(seat) ? "inactive" : "view"

type SeatLookup = {
	readonly room: RoomState
	readonly hash: SecretHash
}

export const seatOf = ({ room, hash }: SeatLookup): Option.Option<SeatId> =>
	Option.map(
		Array.findFirst(playersOf(room), player => sameHash(player.hash, hash)),
		player => player.seat,
	)

type HeldSeatLookup = {
	readonly room: RoomState
	readonly held: ReadonlyArray<SecretHash>
}

type AmbiguousSeat = { readonly kind: "ambiguous-seat" }

/**
 * The seat in this room that `held` belongs to. A request may carry several
 * seat cookies; ones that match no seat are ignored. Cookies matching two
 * different seats are refused, so a cookie planted on a longer path cannot
 * steer a browser into another seat.
 */
export const heldSeat = ({
	room,
	held,
}: HeldSeatLookup): Result.Result<Option.Option<SeatId>, AmbiguousSeat> => {
	const seats = Array.dedupe(Array.getSomes(Array.map(held, hash => seatOf({ room, hash }))))

	return seats.length > 1
		? Result.fail({ kind: "ambiguous-seat" })
		: Result.succeed(Array.head(seats))
}

/** What a seat of a finished game takes along to the room of the next one. */
export const Handover = Schema.Struct({
	seat: SeatId,
	/** The seat's credential, which holds its seat in the next room too. */
	hash: SecretHash,
	sender: Sender,
	settings: RoomSettings,
	/** The next room, or none while the host has yet to create it. */
	next: Schema.Option(RoomCode),
})

export type Handover = typeof Handover.Type

/** A handover as text: an RPC to a Durable Object carries only plain data. */
export const HandoverText = Handover.pipe(Schema.toCodecJson, Schema.fromJsonString)

/** The handover of the seat that `held` belongs to. Only the host gets one before there is a next room. */
export const handoverOf = ({ room, held }: HeldSeatLookup): Result.Result<Handover, RoomRefusal> =>
	Result.flatMap(heldSeat({ room, held }), (seat): Result.Result<Handover, RoomRefusal> => {
		const player = Array.findFirst(playersOf(room), player => Option.contains(seat, player.seat))

		if (Option.isNone(player)) return Result.fail({ kind: "no-seat" })

		if (
			room.kind !== "playing" ||
			room.game.progress.kind !== "finished" ||
			(Option.isNone(room.next) && player.value.seat !== host)
		)
			return Result.fail({ kind: "no-room" })
		const { hash, account, profile } = player.value

		return Result.succeed({
			seat: player.value.seat,
			hash,
			sender: { account, profile },
			settings: room.settings,
			next: room.next,
		})
	})

const isSetupAttempt = Schema.is(SetupAttempt)

const settingsEqual = Schema.toEquivalence(RoomSettings)

/** The part of the settings the engine plays by. */
const rulesOf = ({ turnSeconds: _turnSeconds, ...rules }: RoomSettings): GameRules => rules

const none = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

/** What a move openly gave the bank and took from it. */
const exchangeOf = (attempt: TurnAttempt): Option.Option<TradeTerms> => {
	switch (attempt.kind) {
		case "maritime":
			return Option.some(attempt.terms)
		case "play-year-of-plenty":
			return Option.some({ give: none, receive: attempt.cards })
		case "discard":
			return Option.some({ give: attempt.cards, receive: none })
		default:
			return Option.none()
	}
}

type PlayingRoom = Extract<RoomState, { kind: "playing" }>

type RespondingInput = {
	readonly room: PlayingRoom
	readonly seat: SeatId
}

/** The decline `seat` may send now, unless no offer waits for it or it declined already. */
export const declineOf = ({ room, seat }: RespondingInput): Option.Option<TurnAttempt> => {
	const { turn } = projectFor({ game: room.game, viewer: seat })

	return turn.kind === "responding" && turn.current.kind !== "declined"
		? Option.some(turn.decline)
		: Option.none()
}

type StepInput = {
	readonly room: RoomState
	readonly seat: SeatId
	readonly message: ClientMessage
}

/**
 * Applies one decoded client message from `seat`. Every attempt that names a
 * seat other than the caller's is rejected before the engine sees it. Accepted
 * results may hold a pending draw; `settle` resolves it before anything is
 * stored or sent.
 */
export const step = ({ room, seat, message }: StepInput): Result.Result<RoomState, Rejection> => {
	if (message.kind === "start") {
		if (room.kind !== "lobby") return Result.fail({ kind: "wrong-phase" })

		if (seat !== host) return Result.fail({ kind: "not-host" })

		if (Option.exists(message.settings, seen => !settingsEqual(seen, room.settings)))
			return Result.fail({ kind: "settings-changed" })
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
			settings: room.settings,
			colors: room.colors,
			seats: room.seats,
			setup: withRules(rulesOf(room.settings))(
				createSetup({ board: room.board, seatCount: seatCount.value, generation: 0 }),
			),
			clock: idleClock,
			absent: [],
		})
	}

	if (message.kind === "configure") {
		if (room.kind !== "lobby") return Result.fail({ kind: "wrong-phase" })

		if (seat !== host) return Result.fail({ kind: "not-host" })

		return Result.succeed({
			...room,
			version: next(room.version),
			settings: message.settings,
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
		if (room.kind !== "lobby") return Result.fail({ kind: "wrong-phase" })

		if (seat !== host) return Result.fail({ kind: "not-host" })

		if (message.seat === host || !Array.some(room.seats, claimed => claimed.seat === message.seat))
			return Result.fail({ kind: "not-removable" })

		return Result.succeed({
			...room,
			version: next(room.version),
			seats: Array.filter(room.seats, claimed => claimed.seat !== message.seat),
		})
	}

	if (message.kind === "rename") {
		if (room.kind !== "lobby") return Result.fail({ kind: "wrong-phase" })

		const guest = Array.findFirst(
			playersOf(room),
			player => player.seat === seat && Option.isNone(player.account),
		)

		if (Option.isNone(guest)) return Result.fail({ kind: "not-guest" })

		// A guest seated before guests had names has no number to keep.
		const number = guest.value.profile.pipe(
			Option.map(({ name }) => Str.slice(chosenPart(name).length)(name)),
			Option.filter(Str.isNonEmpty),
			Option.getOrElse(() => "#0001"),
		)

		const name = renumbered({
			name: `${message.name}${number}`,
			others: othersNames(room, seat),
		})

		return Result.succeed({
			...room,
			version: next(room.version),
			seats: Array.map(room.seats, taken =>
				taken === guest.value
					? { ...guest.value, profile: Option.some({ avatar: Option.none(), name }) }
					: taken,
			),
		})
	}

	if (message.kind === "block-trades") {
		if (room.kind !== "playing") return Result.fail({ kind: "wrong-phase" })

		const named = Array.filter(message.seats, id => id !== seat)

		// Nobody's table changes, so neither does the version.
		const updated: PlayingRoom = {
			...room,
			seats: Array.map(room.seats, taken =>
				taken.kind === "player" && taken.seat === seat
					? {
							...taken,
							blocked: Array.filter(
								Array.map(room.game.seats, ({ id }) => id),
								id => (named.includes(id) ? message.blocked : taken.blocked.includes(id)),
							),
						}
					: taken,
			),
		}

		// An offer already on the table is answered at once, whatever this seat said to it before.
		return openOffer(updated).pipe(
			Option.filter(({ from }) => blockedBy({ room: updated, seat }).includes(from)),
			Option.flatMap(() => declineOf({ room: updated, seat })),
			Option.match({
				onNone: () => Result.succeed(updated),
				onSome: attempt =>
					step({ room: updated, seat, message: { kind: "submit", id: message.id, attempt } }),
			}),
		)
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
					settings: room.settings,
					colors: room.colors,
					seats: room.seats,
					game,
					action: Option.none(),
					clock: room.clock,
					absent: room.absent,
					next: Option.none(),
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
		action: Option.some({
			seat,
			kind: attempt.kind,
			auto: false,
			partner: attempt.kind === "confirm-trade" ? Option.some(attempt.partner) : Option.none(),
			resource: attempt.kind === "play-monopoly" ? Option.some(attempt.resource) : Option.none(),
			exchange: exchangeOf(attempt),
		}),
	})
}

/** Uniform server randomness. `below(bound)` returns an integer in `[0, bound)`. */
export class Entropy extends Context.Service<Entropy, EntropyService>()(
	"@settle/server/durable-objects/game-room/room-state/Entropy",
) {}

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

/** Deals the four colors to a new room's seats at random. Seat A, the host's, gets the first. */
export const drawColors = Effect.fn(function* () {
	const { below } = yield* Entropy

	const deal = Effect.fn(function* (left: ReadonlyArray<SeatColor>) {
		const index = yield* below(left.length)

		// `below` stays within the colors left, and there is one for every seat.
		const color = Option.getOrThrow(Array.get(left, index))

		return [color, Array.filter(left, other => other !== color)] as const
	})

	const [A, afterA] = yield* deal(SeatColor.literals)
	const [B, afterB] = yield* deal(afterA)
	const [C, afterC] = yield* deal(afterB)
	const [D] = yield* deal(afterC)

	return { A, B, C, D } satisfies SeatColors
})

/** A room whose game just started, with the seat that goes first drawn from the table. */
export const drawFirst = Effect.fn(function* (room: RoomState) {
	if (room.kind !== "placing") return room
	const { below } = yield* Entropy
	const index = yield* below(room.setup.seatCount)

	// `below` stays within the seated part of the roster.
	const first = Option.getOrThrow(Array.get(roster, index))

	return { ...room, setup: withFirst(first)(room.setup) }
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

/** The room's last action, with what the bank paid when it was a roll. Only the dice tell that. */
const withPayment = (before: PlayingRoom, after: Game) => {
	const held = (game: Game, resource: Resource) =>
		Num.sumAll(Array.map(game.seats, ({ hand }) => hand[resource]))

	const receive = Record.map(
		none,
		(_, resource) => held(after, resource) - held(before.game, resource),
	)

	return Option.map(before.action, action =>
		action.kind === "roll" ? { ...action, exchange: Option.some({ give: none, receive }) } : action,
	)
}

/**
 * Resolves every pending draw inside the current event, so no pending or
 * failed entropy state is ever stored or sent.
 */
export const settle = Effect.fn(function* (room: RoomState) {
	if (room.kind !== "playing") return room
	let { game } = room

	for (;;) {
		const resolved = yield* drawOnce(game)

		if (Option.isNone(resolved)) return { ...room, game, action: withPayment(room, game) }
		game = resolved.value
	}
})

type ViewForInput = {
	readonly room: RoomState
	readonly viewer: SeatId
}

/** `viewer`'s view of the game. An offer from a seat it blocks asks nothing of it. */
const playerView = ({ room, viewer }: { readonly room: PlayingRoom; readonly viewer: SeatId }) => {
	const view = projectFor({ game: room.game, viewer })

	const isBlocked = Option.exists(openOffer(room), ({ from }) =>
		blockedBy({ room, seat: viewer }).includes(from),
	)

	return isBlocked ? { ...view, turn: { kind: "none" } as const } : view
}

/** Projects the room for one seat. This is the only source of `RoomSnapshot` stage content. */
export const viewFor = ({ room, viewer }: ViewForInput): RoomStage => {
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
				kind: "setup",
				viewer,
				board: room.setup.board,
				view: projectPlacement({ setup: room.setup, viewer }),
			}
		case "playing":
			return {
				kind: "playing",
				viewer,
				board: room.game.board,
				view: playerView({ room, viewer }),
				action: room.action,
			}
	}
}
