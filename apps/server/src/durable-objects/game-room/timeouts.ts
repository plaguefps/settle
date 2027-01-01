import type { PlayerTurn, SeatId, SetupAttempt } from "@settle/game-engine"
import type { ClientMessage, Rejection } from "@settle/protocol"
import { type BotAttempt, type BotView, decide } from "@settle/bots"
import { Array, Clock, Context, Effect, Layer, Option, Result } from "effect"
import {
	absentOf,
	blocksOffer,
	botsOf,
	type ClockRules,
	clockOf,
	type Due,
	dueOf,
	idleTurnLimit,
	idleTurns,
	mainOf,
	type MainKey,
	type MoveKind,
	markActive,
	mainBudget,
	reconcile,
	resume,
	RoomClocks,
	turnBudget,
	sideBudget,
	sideOf,
	standInSeats,
	thinksUntil,
	withAbsent,
	withClock,
} from "./clock"
import { declineOf, drawFirst, type RoomState, settle, step, viewFor } from "./room-state"

/** Decision-maker service interface for bot seats and expired decisions. */
export type BotService = {
	readonly decide: (view: BotView) => Effect.Effect<Option.Option<BotAttempt>>
}

type SeatArrival = {
	readonly room: RoomState
	readonly seat: SeatId
	readonly join: boolean
}

/**
 * The decision-maker the room hands a bot seat's decisions and expired ones to. It receives only
 * `botView` of the seat it plays, never the room.
 */
export class Bot extends Context.Service<Bot, BotService>()(
	"@settle/server/durable-objects/game-room/timeouts/Bot",
) {}

/** The heuristic bot from `@settle/bots`. */
export const heuristicBot = Layer.succeed(Bot, { decide })

/**
 * What made a room move: a sub-decision's clock, the main clock, the bot
 * playing out a main decision, or the bot answering a bot seat's or an absent
 * seat's discard or offer, which the room does too for a seat that blocks it.
 */
export type MoveCause = Due["which"]

/** One move the room made for a seat. A rejected one is an engine or bot defect and is logged. */
export type RoomMove = {
	readonly seat: SeatId
	readonly kind: MoveKind
	readonly cause: MoveCause
	readonly accepted: boolean
}

type Step = { readonly room: RoomState; readonly moves: ReadonlyArray<RoomMove> }

const isSetupAttempt = (attempt: BotAttempt): attempt is SetupAttempt => "placement" in attempt

export const kindOf = (attempt: BotAttempt): RoomMove["kind"] =>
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
						next: Option.some(now + turnBudget(rules)(room)),
					})),
				},
			})
		case "stand":
			return withClock({
				room,
				clock: {
					...clock,
					standIn: Option.map(clock.standIn, () => now + turnBudget(rules)(room)),
				},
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
						timer: {
							kind: "running" as const,
							deadline: now + mainBudget(rules)(room)(key.decision),
						},
					})),
				},
			})
	}
})

const nothing = (room: RoomState): Step => ({ room, moves: [] })

const retried = (room: RoomState, cause: MoveCause) => Effect.map(retryLater(room, cause), nothing)

type MadeByRoomInput = {
	/** The room before the move, and after it. */
	readonly before: RoomState
	readonly room: RoomState
	readonly seat: SeatId
}

/**
 * The last action of a room that just moved `seat` itself. For a player's seat
 * it is marked as made for the player; a bot seat's move is its own. So is a
 * decline a player at the table asked for by a block, or the mark would tell the
 * others of it.
 */
const madeByRoom = ({ before, room, seat }: MadeByRoomInput): RoomState =>
	room.kind === "playing" &&
	!botsOf(room).includes(seat) &&
	(absentOf(room).includes(seat) || !blocksOffer({ room: before, seat }))
		? { ...room, action: Option.map(room.action, action => ({ ...action, auto: true })) }
		: room

/** `room` with the bot's open offer this turn recorded, so the bot makes at most one offer a turn. */
const noteOffer = (room: RoomState, attempt: BotAttempt): RoomState => {
	if (isSetupAttempt(attempt) || attempt.kind !== "propose-trade") return room
	const clock = clockOf(room)

	return withClock({
		room,
		clock: {
			...clock,
			bot: Option.map(clock.bot, playing => ({
				...playing,
				asked: [...playing.asked, attempt.expected.seat],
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

	const committed = yield* commit(
		noteOffer(madeByRoom({ before: room, room: stepped.success, seat }), attempt),
		0,
	)

	return { room: committed, moves: [{ ...made, accepted: true }] } satisfies Step
})

type BotViewInput = {
	readonly room: RoomState
	readonly seat: SeatId
}

/**
 * What the bot is shown to decide for `seat`: that seat's own view, less the
 * choices the bot may not make there. Everything that asks the bot goes
 * through here.
 *
 * - Only a seat the host gave to a bot trades. For a player who is away the bot
 *   cannot accept an offer or make one, so nobody returns to find their cards
 *   traded.
 * - A bot asks each seat at most once a turn. It remembers nothing itself.
 */
export const botView = ({ room, seat }: BotViewInput): BotView => {
	const view = viewFor({ room, viewer: seat })

	if (view.kind !== "playing") return view
	const trades = botsOf(room).includes(seat)
	const playout = Option.filter(clockOf(room).bot, ({ key }) => key.seat === seat)

	const asked = Option.match(playout, {
		onNone: (): ReadonlyArray<SeatId> => [],
		onSome: playing => playing.asked,
	})

	const narrowed = (turn: PlayerTurn): PlayerTurn => {
		switch (turn.kind) {
			case "actions":
				return !trades || asked.length > 0 ? { ...turn, proposal: Option.none() } : turn
			case "offering":
				return trades
					? { ...turn, replace: Option.none() }
					: { ...turn, confirmations: [], replace: Option.none() }
			case "responding":
				return trades ? turn : { ...turn, accept: Option.none(), counter: Option.none() }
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

/** `room` with `seat` marked absent if its player was idle up to the limit for the `decision` that ran out. */
const noteAbsence = (
	room: RoomState,
	seat: SeatId,
	decision: keyof typeof idleTurnLimit,
): RoomState =>
	idleTurns({ clock: clockOf(room), seat }) >= idleTurnLimit[decision]
		? withAbsent({ room, absent: [...absentOf(room), seat] })
		: room

/** Hands a placement turn that ran out to the bot, which places the first piece at once. */
const startPlayout = Effect.fn(function* (room: RoomState, key: MainKey) {
	const now = yield* Clock.currentTimeMillis

	return nothing(
		withClock({
			room,
			clock: {
				...clockOf(room),
				main: Option.none(),
				bot: Option.some({
					key,
					next: Option.some(now),
					asked: [],
					considered: true,
					opened: Option.none(),
				}),
			},
		}),
	)
})

/**
 * Ends a turn that ran out, cancelling an offer still open first. The room
 * makes no other move: what the player did not do stays undone, and their cards
 * stay theirs.
 */
const endTurn = Effect.fn(function* (room: RoomState, seat: SeatId) {
	const cancelled = yield* cancelOffer(room, "main")
	const { room: ready, moves } = Option.getOrElse(cancelled, () => nothing(room))
	const view = viewFor({ room: ready, viewer: seat })

	if (view.kind !== "playing" || view.view.turn.kind !== "actions") {
		const later = yield* retryLater(ready, "main")

		return { room: later, moves }
	}

	const ended = yield* move(ready, seat, view.view.turn.endTurn, "main")

	return { room: ended.room, moves: [...moves, ...ended.moves] }
})

/** A sub-decision ran out: the offer is cancelled, or the bot decides for the first seat owing it. */
const expireSide = Effect.fn(function* (room: RoomState) {
	const side = sideOf(room)

	if (Option.isNone(side)) return yield* retried(room, "side")

	if (side.value.key.decision === "trade") {
		const cancelled = yield* cancelOffer(room, "side")

		return Option.getOrElse(cancelled, () => nothing(room))
	}

	// A discard window expires for every seat still owing, one after another: its deadline stays past,
	// so the next seat is due at once, and each discard is a step of its own that every seat sees.
	for (const seat of side.value.seats) {
		const made = yield* botMove(room, seat, "side")

		if (Option.isSome(made)) return made.value
	}

	return yield* retried(room, "side")
})

/**
 * The placement, roll, or turn clock ran out. The room makes the move the
 * seat owed: it places, rolls, or ends the turn. A seat whose player has been
 * idle too long also becomes absent when its placement or turn runs out: the
 * room closes its sockets, and the bot plays every later decision it owes until
 * the player joins again.
 */
const expireMain = Effect.fn(function* (room: RoomState) {
	const main = mainOf(room)

	if (Option.isNone(main)) return nothing(room)
	const { decision, seat } = main.value

	if (decision === "placement")
		return yield* startPlayout(noteAbsence(room, seat, decision), main.value)

	if (decision === "turn") return yield* endTurn(noteAbsence(room, seat, decision), seat)
	const view = viewFor({ room, viewer: seat })

	// The seat rolls: the room submits the roll its own view projects.
	if (view.kind === "playing" && view.view.turn.kind === "awaiting-roll")
		return yield* move(room, seat, view.view.turn.roll, "main")

	return yield* retried(room, "main")
})

/**
 * The bot playing out a turn makes its next move, reading the room as it is now.
 * A move that takes more thought than a `pace` waits first, and the bot then
 * decides again, so what happened meanwhile counts.
 */
const playOn = Effect.fn(function* (room: RoomState) {
	const clock = clockOf(room)
	const playing = clock.bot

	if (Option.isNone(playing)) return nothing(room)
	const { key, next, considered } = playing.value
	const bot = yield* Bot
	const attempt = yield* bot.decide(botView({ room, seat: key.seat }))

	if (Option.isSome(attempt)) {
		const now = yield* Clock.currentTimeMillis
		const rules = yield* RoomClocks
		const woke = Option.getOrElse(next, () => now)
		const until = thinksUntil({ kind: kindOf(attempt.value), woke, rules })

		return considered || until <= woke
			? yield* move(room, key.seat, attempt.value, "bot")
			: nothing(
					withClock({
						room,
						clock: {
							...clock,
							bot: Option.some({ ...playing.value, next: Option.some(until), considered: true }),
						},
					}),
				)
	}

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
 * own turn: it discards, or answers an offer. An offer that a seat blocks is
 * declined without asking the bot. One move per pause, in seat order.
 */
const standIn = Effect.fn(function* (room: RoomState) {
	for (const seat of standInSeats({ room, clock: clockOf(room) })) {
		const decline =
			room.kind === "playing" && blocksOffer({ room, seat })
				? declineOf({ room, seat })
				: Option.none()

		const made = yield* Option.match(decline, {
			onNone: () => botMove(room, seat, "stand"),
			onSome: attempt => Effect.asSome(move(room, seat, attempt, "stand")),
		})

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
 * decision already made. `passed` holds the room at each version on the way to
 * `room`, for a seat that skips one cannot tell what its move did.
 */
export const catchUp = Effect.fn("GameRoom.catchUp")(function* (room: RoomState) {
	let current = room
	const moves: Array<RoomMove> = []

	const stages: Array<RoomState> = []

	const caughtUp = () => ({
		room: current,
		moves,
		passed: Array.filter(stages, ({ version }) => version !== current.version),
	})

	if (Option.isSome(room.emptySince)) return caughtUp()

	for (let round = 0; round < maxExpiries; round++) {
		const now = yield* Clock.currentTimeMillis
		const due = dueOf(clockOf(current))

		if (Option.isNone(due) || due.value.at > now) return caughtUp()
		const made = yield* expire(current, due.value.which)
		current = made.room
		moves.push(...made.moves)

		if (made.moves.length > 0) stages.push(made.room)
	}

	yield* Effect.logError("GameRoom clock catch-up did not settle")

	return caughtUp()
})

/**
 * The room as `seat`'s player finds it: running again if it was paused. A seat
 * that is absent and did not choose to join is nobody's return, so its room
 * stays paused.
 */
const attendedBy = Effect.fn(function* ({ room, seat, join }: SeatArrival) {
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

type HandleInput = {
	readonly room: RoomState
	readonly seat: SeatId
	readonly message: ClientMessage
}

/**
 * One seat's message as the room handles it: first every room move already
 * due, then the seat's own move against the result. `caught` is the room
 * after those room moves, whether or not the seat's move is accepted. Sending
 * anything shows the player is there, even a move the room refuses or one that
 * came too late. An absent seat's message is refused: the bot plays that seat
 * until its player joins again.
 */
export const handle = Effect.fn("GameRoom.handle")(function* ({
	room,
	seat,
	message,
}: HandleInput) {
	const caught = yield* attendedBy({ room: markActive({ room, seat }), seat, join: false }).pipe(
		Effect.flatMap(catchUp),
	)

	if (absentOf(caught.room).includes(seat)) {
		const outcome: Result.Result<RoomState, Rejection> = Result.fail({ kind: "absent" })

		return { caught, outcome }
	}

	const stepped = step({ room: caught.room, seat, message })

	const rules = yield* RoomClocks

	const outcome: Result.Result<RoomState, Rejection> = yield* Result.match(stepped, {
		onFailure: rejection => Effect.succeed(Result.fail(rejection)),
		onSuccess: next =>
			Effect.map(
				// Nothing moved, so a bot's next move keeps its time.
				next.version === caught.room.version
					? arm(next)
					: Effect.flatMap(
							message.kind === "start" ? drawFirst(next) : Effect.succeed(next),
							drawn => commit(drawn, bonusFor(rules, caught.room, seat, message)),
						),
				Result.succeed,
			),
	})

	return { caught, outcome }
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
export const admit = Effect.fn("GameRoom.admit")(function* ({ room, seat, join }: SeatArrival) {
	const caught = yield* attendedBy({ room, seat, join }).pipe(Effect.flatMap(catchUp))
	const absent = absentOf(caught.room)

	if (!join || !absent.includes(seat)) return caught
	const now = yield* Clock.currentTimeMillis
	const rules = yield* RoomClocks

	const back = withAbsent({
		room: markActive({ room: caught.room, seat }),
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

	return { ...caught, room: withClock({ room: back, clock: rearmed }) }
})
