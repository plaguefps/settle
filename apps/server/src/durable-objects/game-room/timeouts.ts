import type { PlayerTurn, SeatId, SetupAttempt, TurnAttempt } from "@settle/game-engine"
import type { ClientMessage, Rejection } from "@settle/protocol"
import { type BotAttempt, type BotView, decide } from "@settle/bots"
import { Array, Clock, Context, Effect, Layer, Option, Result } from "effect"
import {
	absentOf,
	botsOf,
	type ClockRules,
	clockOf,
	type Due,
	dueOf,
	mainOf,
	type MainKey,
	reconcile,
	resume,
	RoomClocks,
	sideBudget,
	sideOf,
	standInSeats,
	withAbsent,
	withClock,
} from "./clock"
import { claimSeat, type RoomState, type SecretHash, settle, step, viewFor } from "./room-state"

/**
 * The decision-maker the room hands a bot seat's decisions and expired ones to. It receives only
 * `botView` of the seat it plays, never the room.
 */
export class Bot extends Context.Service<
	Bot,
	{ readonly decide: (view: BotView) => Effect.Effect<Option.Option<BotAttempt>> }
>()("@settle/server/durable-objects/game-room/timeouts/Bot") {}

/** The heuristic bot from `@settle/bots`. */
export const heuristicBot = Layer.succeed(Bot, { decide })

/**
 * What made a room move: a sub-decision's clock, the main clock, the bot
 * playing out a main decision, or the bot answering a bot seat's or an absent
 * seat's discard or offer.
 */
export type MoveCause = Due["which"]

/** One move the room made for a seat. A rejected one is an engine or bot defect and is logged. */
export type RoomMove = {
	readonly seat: SeatId
	readonly kind: TurnAttempt["kind"] | "place-settlement" | "place-road"
	readonly cause: MoveCause
	readonly accepted: boolean
}

type Step = { readonly room: RoomState; readonly moves: ReadonlyArray<RoomMove> }

const isSetupAttempt = (attempt: BotAttempt): attempt is SetupAttempt => "placement" in attempt

const kindOf = (attempt: BotAttempt): RoomMove["kind"] =>
	isSetupAttempt(attempt) ? `place-${attempt.placement.kind}` : attempt.kind

/**
 * Settles an accepted transition and rearms the clocks at the current time.
 * `bonus` is time the active seat's own action earned on its turn clock.
 */
export const commit = Effect.fn("GameRoom.commit")(function* (stepped: RoomState, bonus: number) {
	const settled = yield* settle(stepped)
	const now = yield* Clock.currentTimeMillis
	const rules = yield* RoomClocks

	const clock = reconcile({
		room: settled,
		clock: clockOf(stepped),
		now,
		rules,
		moved: true,
		bonus,
	})

	return withClock({ room: settled, clock })
})

/** Rearms an unchanged room, such as one just loaded. A stored room with idle clocks gets fresh ones. */
export const arm = Effect.fn("GameRoom.arm")(function* (room: RoomState) {
	const now = yield* Clock.currentTimeMillis
	const rules = yield* RoomClocks
	const clock = reconcile({ room, clock: clockOf(room), now, rules, moved: false, bonus: 0 })

	return withClock({ room, clock })
})

/**
 * Starts the clock that ran out over again, so a move the room could not make
 * waits a whole clock before it is tried again instead of spinning.
 */
const retryLater = Effect.fn(function* (room: RoomState, cause: MoveCause) {
	const now = yield* Clock.currentTimeMillis
	const rules = yield* RoomClocks
	const clock = clockOf(room)

	switch (cause) {
		case "bot":
			return withClock({
				room,
				clock: {
					...clock,
					// A rejected playout move waits a whole turn clock; clearing `next`
					// would leave nothing due and stall the room.
					bot: Option.map(clock.bot, playing => ({
						...playing,
						next: Option.some(now + rules.turn),
					})),
				},
			})
		case "stand":
			return withClock({
				room,
				clock: { ...clock, standIn: Option.map(clock.standIn, () => now + rules.turn) },
			})
		case "side":
			return withClock({
				room,
				clock: {
					...clock,
					side: Option.map(clock.side, ({ key }) => ({
						key,
						deadline: now + sideBudget(rules)(key.decision),
					})),
				},
			})
		case "main":
			return withClock({
				room,
				clock: {
					...clock,
					main: Option.map(clock.main, ({ key }) => ({
						key,
						timer: { kind: "running" as const, deadline: now + rules[key.decision] },
					})),
				},
			})
	}
})

const nothing = (room: RoomState): Step => ({ room, moves: [] })

const retried = (room: RoomState, cause: MoveCause) => Effect.map(retryLater(room, cause), nothing)

/**
 * The last action of a room that just moved `seat` itself. For a player's seat
 * it is marked as made for the player; a bot seat's move is its own.
 */
const madeByRoom = (room: RoomState, seat: SeatId): RoomState =>
	room.kind === "playing" && !botsOf(room).includes(seat)
		? { ...room, action: Option.map(room.action, action => ({ ...action, auto: true })) }
		: room

/** `room` with the seat a playout just offered a trade to recorded, so the bot asks it only once a turn. */
const noteOffer = (room: RoomState, attempt: BotAttempt): RoomState => {
	if (isSetupAttempt(attempt) || attempt.kind !== "propose-trade") return room
	const clock = clockOf(room)

	return withClock({
		room,
		clock: {
			...clock,
			bot: Option.map(clock.bot, playing => ({
				...playing,
				asked: [...playing.asked, attempt.to],
			})),
		},
	})
}

/** Submits `attempt` for `seat` as a room move. */
const move = Effect.fn(function* (
	room: RoomState,
	seat: SeatId,
	attempt: BotAttempt,
	cause: MoveCause,
) {
	const message: ClientMessage = { kind: "submit", id: 0, attempt }
	const stepped = step({ room, seat, message })
	const made = { seat, kind: kindOf(attempt), cause }

	if (Result.isFailure(stepped)) {
		yield* Effect.logError("GameRoom room move rejected", { ...made, reason: stepped.failure })
		const later = yield* retryLater(room, cause)

		return { room: later, moves: [{ ...made, accepted: false }] } satisfies Step
	}

	const committed = yield* commit(noteOffer(madeByRoom(stepped.success, seat), attempt), 0)

	return { room: committed, moves: [{ ...made, accepted: true }] } satisfies Step
})

/**
 * What the bot is shown to decide for `seat`: that seat's own view, less the
 * choices the bot may not make there. Everything that asks the bot goes
 * through here.
 *
 * - On a turn whose clock ran out it plays no development card.
 * - Only a seat the host gave to a bot trades. For a player who is away, or out
 *   of time, the bot cannot accept an offer or make one, so nobody returns to
 *   find their cards traded.
 * - A bot asks each seat at most once a turn. It remembers nothing itself.
 */
export const botView = ({
	room,
	seat,
}: {
	readonly room: RoomState
	readonly seat: SeatId
}): BotView => {
	const view = viewFor({ room, viewer: seat })

	if (view.kind !== "playing") return view
	const trades = botsOf(room).includes(seat)
	const playout = Option.filter(clockOf(room).bot, ({ key }) => key.seat === seat)
	const plays = Option.match(playout, { onNone: () => true, onSome: ({ cards }) => cards })

	const asked = Option.match(playout, {
		onNone: (): ReadonlyArray<SeatId> => [],
		onSome: playing => playing.asked,
	})

	const narrowed = (turn: PlayerTurn): PlayerTurn => {
		switch (turn.kind) {
			case "awaiting-roll":
				return plays ? turn : { ...turn, plays: [] }
			case "actions":
				return {
					...turn,
					plays: plays ? turn.plays : [],
					proposals: trades ? Array.filter(turn.proposals, ({ to }) => !asked.includes(to)) : [],
				}
			case "responding":
				return trades ? turn : { ...turn, accept: Option.none() }
			default:
				return turn
		}
	}

	return { ...view, view: { ...view.view, turn: narrowed(view.view.turn) } }
}

/** Asks the bot for `seat`'s decision, and makes it. */
const botMove = Effect.fn(function* (room: RoomState, seat: SeatId, cause: MoveCause) {
	const bot = yield* Bot
	const attempt = yield* bot.decide(botView({ room, seat }))

	if (Option.isNone(attempt)) return Option.none<Step>()
	const made = yield* move(room, seat, attempt.value, cause)

	return Option.some(made)
})

/**
 * Cancels the open trade offer: the room withdraws it with the close the
 * offering seat's own view projects. The bot never answers it.
 */
const cancelOffer = Effect.fn(function* (room: RoomState, cause: MoveCause) {
	if (room.kind !== "playing" || room.game.progress.kind !== "running") return Option.none<Step>()
	const { activity } = room.game.progress

	if (activity.kind !== "ready" || Option.isNone(activity.offer)) return Option.none<Step>()
	const { from } = activity.offer.value
	const view = viewFor({ room, viewer: from })

	if (view.kind !== "playing" || view.view.turn.kind !== "offering") return Option.none<Step>()
	const made = yield* move(room, from, view.view.turn.close, cause)

	return Option.some(made)
})

/**
 * Hands a main decision that ran out to the bot, which moves at once or after
 * a pace. A turn or placement clock running out also marks its seat absent:
 * the room closes that seat's sockets, and the bot plays every later decision
 * it owes until the player joins again.
 */
const startPlayout = Effect.fn(function* (room: RoomState, key: MainKey) {
	const now = yield* Clock.currentTimeMillis
	const clock = clockOf(room)

	const playing = withClock({
		room: withAbsent({ room, absent: [...absentOf(room), key.seat] }),
		clock: {
			...clock,
			main: Option.none(),
			// The turn that ran out ends without a card play, as if the player never chose one.
			bot: Option.some({
				key,
				next: Option.some(now),
				cards: key.decision !== "turn",
				asked: [],
			}),
		},
	})

	// An offer still open when the turn runs out is cancelled first; the bot then waits a pace.
	const cancelled = yield* cancelOffer(playing, "main")

	return Option.getOrElse(cancelled, () => nothing(playing))
})

/** A sub-decision ran out: the offer is cancelled, or the bot decides for every seat owing it. */
const expireSide = Effect.fn(function* (room: RoomState) {
	const side = sideOf(room)

	if (Option.isNone(side)) return yield* retried(room, "side")

	if (side.value.key.decision === "trade") {
		const cancelled = yield* cancelOffer(room, "side")

		return Option.getOrElse(cancelled, () => nothing(room))
	}

	let current = room
	const moves: Array<RoomMove> = []

	// A discard window expires for every seat still owing; the others belong to one seat.
	for (const seat of side.value.seats) {
		const made = yield* botMove(current, seat, "side")

		if (Option.isSome(made)) {
			current = made.value.room
			moves.push(...made.value.moves)
		}
	}

	return moves.length === 0 ? yield* retried(current, "side") : { room: current, moves }
})

/** The placement, roll, or turn clock ran out. */
const expireMain = Effect.fn(function* (room: RoomState) {
	const main = mainOf(room)

	if (Option.isNone(main)) return nothing(room)

	if (main.value.decision !== "roll") return yield* startPlayout(room, main.value)
	const view = viewFor({ room, viewer: main.value.seat })

	// The seat rolls: the room submits the roll its own view projects.
	if (view.kind === "playing" && view.view.turn.kind === "awaiting-roll")
		return yield* move(room, main.value.seat, view.view.turn.roll, "main")

	return yield* retried(room, "main")
})

/** The bot playing out a turn makes its next move, reading the room as it is now. */
const playOn = Effect.fn(function* (room: RoomState) {
	const clock = clockOf(room)
	const playing = clock.bot

	if (Option.isNone(playing)) return nothing(room)
	const made = yield* botMove(room, playing.value.key.seat, "bot")

	if (Option.isSome(made)) return made.value

	// The seat owes nothing now, such as while another seat answers its offer. The next
	// transition wakes the bot again.
	return nothing(
		withClock({
			room,
			clock: { ...clock, bot: Option.some({ ...playing.value, next: Option.none() }) },
		}),
	)
})

/**
 * The bot answers a sub-decision for a bot seat or an absent seat outside its
 * own turn: it discards, or answers an offer. One move per pace, in seat order.
 */
const standIn = Effect.fn(function* (room: RoomState) {
	for (const seat of standInSeats({ room, clock: clockOf(room) })) {
		const made = yield* botMove(room, seat, "stand")

		if (Option.isSome(made)) return made.value
	}

	return yield* retried(room, "stand")
})

const expire = (room: RoomState, which: MoveCause) => {
	switch (which) {
		case "side":
			return expireSide(room)
		case "main":
			return expireMain(room)
		case "bot":
			return playOn(room)
		case "stand":
			return standIn(room)
	}
}

/** A runaway loop is a defect; this bounds one event's room moves far above any real need. */
const maxExpiries = 64

/**
 * Makes every room move whose time has come, earliest first, as of the current
 * time. Nothing is due in a paused room, however long it has waited. Deadlines
 * are authoritative: the alarm runs this, and so does every incoming event
 * before its own move, so a move that arrives after its deadline finds the
 * decision already made.
 */
export const catchUp = Effect.fn("GameRoom.catchUp")(function* (room: RoomState) {
	let current = room
	const moves: Array<RoomMove> = []

	if (Option.isSome(room.emptySince)) return { room, moves }

	for (let round = 0; round < maxExpiries; round++) {
		const now = yield* Clock.currentTimeMillis
		const due = dueOf(clockOf(current))

		if (Option.isNone(due) || due.value.at > now) return { room: current, moves }
		const made = yield* expire(current, due.value.which)
		current = made.room
		moves.push(...made.moves)
	}

	yield* Effect.logError("GameRoom clock catch-up did not settle")

	return { room: current, moves }
})

/**
 * The room as `seat`'s player finds it: running again if it was paused. A seat
 * that is absent and did not choose to join is nobody's return, so its room
 * stays paused.
 */
const attendedBy = Effect.fn(function* ({
	room,
	seat,
	join,
}: {
	readonly room: RoomState
	readonly seat: SeatId
	readonly join: boolean
}) {
	if (!join && absentOf(room).includes(seat)) return room
	const now = yield* Clock.currentTimeMillis

	return resume({ room, now })
})

/**
 * Time the seat's own move earns: an accepted turn action by the active seat
 * after its roll. The clock module ignores it for anything but the turn clock.
 */
const bonusFor = (rules: ClockRules, room: RoomState, seat: SeatId, message: ClientMessage) =>
	message.kind === "submit" &&
	!("placement" in message.attempt) &&
	Option.exists(mainOf(room), main => main.decision === "turn" && main.seat === seat)
		? rules.actionBonus[message.attempt.kind]
		: 0

/**
 * One seat's message as the room handles it: first every room move already
 * due, then the seat's own move against the result. `caught` is the room
 * after those room moves, whether or not the seat's move is accepted. An
 * absent seat's message is refused: the bot plays that seat until its player
 * joins again.
 */
export const handle = Effect.fn("GameRoom.handle")(function* ({
	room,
	seat,
	message,
}: {
	readonly room: RoomState
	readonly seat: SeatId
	readonly message: ClientMessage
}) {
	const caught = yield* attendedBy({ room, seat, join: false }).pipe(Effect.flatMap(catchUp))

	if (absentOf(caught.room).includes(seat)) {
		const outcome: Result.Result<RoomState, Rejection> = Result.fail({ kind: "absent" })

		return { caught, outcome }
	}

	const stepped = step({ room: caught.room, seat, message })

	const rules = yield* RoomClocks

	const outcome: Result.Result<RoomState, Rejection> = yield* Result.match(stepped, {
		onFailure: rejection => Effect.succeed(Result.fail(rejection)),
		onSuccess: next =>
			Effect.map(commit(next, bonusFor(rules, caught.room, seat, message)), Result.succeed),
	})

	return { caught, outcome }
})

/**
 * A claim as the room handles it: first every room move already due, then the
 * claim against the result. `caught` is the room after those moves, whether or
 * not the claim is granted.
 *
 * A player who takes a bot's seat answers for it from now on, so a discard or
 * an offer reply it owes starts a fresh clock, which a discard window shares
 * with the other seats owing one. A claim is no connection: a paused room stays
 * paused, and the fresh clock starts where the others stopped, so it is whole
 * once {@link resume} moves them all later.
 */
export const claim = Effect.fn("GameRoom.claim")(function* ({
	room,
	hash,
	held,
}: {
	readonly room: RoomState
	readonly hash: SecretHash
	readonly held: ReadonlyArray<SecretHash>
}) {
	const caught = yield* catchUp(room)
	const claimed = claimSeat({ room: caught.room, hash, held })

	if (Result.isFailure(claimed) || !claimed.success.fresh) return { caught, outcome: claimed }
	const { seat, room: taken } = claimed.success
	const time = yield* Clock.currentTimeMillis
	const rules = yield* RoomClocks
	const clock = clockOf(taken)
	const owes = Option.exists(sideOf(taken), ({ seats }) => seats.includes(seat))

	const rearmed = reconcile({
		room: taken,
		clock: owes ? { ...clock, side: Option.none() } : clock,
		now: Option.getOrElse(taken.emptySince, () => time),
		rules,
		moved: false,
		bonus: 0,
	})

	return {
		caught,
		outcome: Result.succeed({
			...claimed.success,
			room: withClock({ room: taken, clock: rearmed }),
		}),
	}
})

/**
 * The room as a new socket for `seat` finds it, after every room move already
 * due. A paused room continues first, with the time each clock had left. Only a
 * socket whose player chose to join, marked by the protocol's join query, takes
 * an absent seat back: the bot stops playing it, and the decision it owes
 * starts a normal clock from now. Any other socket, such as a tab reconnecting
 * on its own after a drop, finds the seat still absent and is closed for
 * inactivity.
 */
export const admit = Effect.fn("GameRoom.admit")(function* ({
	room,
	seat,
	join,
}: {
	readonly room: RoomState
	readonly seat: SeatId
	readonly join: boolean
}) {
	const caught = yield* attendedBy({ room, seat, join }).pipe(Effect.flatMap(catchUp))
	const absent = absentOf(caught.room)

	if (!join || !absent.includes(seat)) return caught
	const now = yield* Clock.currentTimeMillis
	const rules = yield* RoomClocks

	const back = withAbsent({
		room: caught.room,
		absent: Array.filter(absent, other => other !== seat),
	})

	const clock = clockOf(back)

	const rearmed = reconcile({
		room: back,
		// The playout the bot was making for this seat ends with its absence.
		clock: { ...clock, bot: Option.filter(clock.bot, ({ key }) => key.seat !== seat) },
		now,
		rules,
		moved: false,
		bonus: 0,
	})

	return { room: withClock({ room: back, clock: rearmed }), moves: caught.moves }
})
