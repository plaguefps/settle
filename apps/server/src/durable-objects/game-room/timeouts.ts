import type { SeatId, SetupAttempt, TurnAttempt } from "@settle/game-engine"
import type { ClientMessage, Rejection } from "@settle/protocol"
import { type BotAttempt, type BotView, decide } from "@settle/bots"
import { Clock, Context, Effect, Layer, Option, Result } from "effect"
import {
	type ClockRules,
	clockOf,
	type Due,
	dueOf,
	mainOf,
	type MainKey,
	reconcile,
	RoomClocks,
	type SideDecision,
	sideOf,
	withClock,
} from "./clock"
import { type RoomState, settle, step, viewFor } from "./room-state"

/**
 * The decision-maker the room hands an expired decision to. It receives only
 * `viewFor` the seat it plays, never the room.
 */
export class Bot extends Context.Service<
	Bot,
	{ readonly decide: (view: BotView) => Effect.Effect<Option.Option<BotAttempt>> }
>()("@settle/server/durable-objects/game-room/timeouts/Bot") {}

/** The heuristic bot from `@settle/bots`. */
export const heuristicBot = Layer.succeed(Bot, { decide })

/** What made a room move: a sub-decision's clock, the main clock, or a bot playing out a turn. */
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

const sideBudget = (rules: ClockRules, decision: SideDecision) =>
	decision === "free-road" ? rules.freeRoad : rules[decision]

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
					bot: Option.map(clock.bot, ({ key }) => ({ key, next: Option.some(now + rules.turn) })),
				},
			})
		case "side":
			return withClock({
				room,
				clock: {
					...clock,
					side: Option.map(clock.side, ({ key }) => ({
						key,
						deadline: now + sideBudget(rules, key.decision),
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

/** The last action of a room the room itself moved, marked as made for the seat. */
const madeByRoom = (room: RoomState): RoomState =>
	room.kind === "playing"
		? { ...room, action: Option.map(room.action, action => ({ ...action, auto: true })) }
		: room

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

	const committed = yield* commit(madeByRoom(stepped.success), 0)

	return { room: committed, moves: [{ ...made, accepted: true }] } satisfies Step
})

/** Asks the bot for `seat`'s decision from that seat's own view, and makes it. */
const botMove = Effect.fn(function* (room: RoomState, seat: SeatId, cause: MoveCause) {
	const bot = yield* Bot
	const attempt = yield* bot.decide(viewFor({ room, viewer: seat }))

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

/** Hands a main decision that ran out to the bot, which moves at once or after a pace. */
const startPlayout = Effect.fn(function* (room: RoomState, key: MainKey) {
	const now = yield* Clock.currentTimeMillis
	const clock = clockOf(room)

	const playing = withClock({
		room,
		clock: { ...clock, main: Option.none(), bot: Option.some({ key, next: Option.some(now) }) },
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
			clock: { ...clock, bot: Option.some({ key: playing.value.key, next: Option.none() }) },
		}),
	)
})

const expire = (room: RoomState, which: MoveCause) => {
	switch (which) {
		case "side":
			return expireSide(room)
		case "main":
			return expireMain(room)
		case "bot":
			return playOn(room)
	}
}

/** A runaway loop is a defect; this bounds one event's room moves far above any real need. */
const maxExpiries = 64

/**
 * Makes every room move whose time has come, earliest first, as of the
 * current time. Deadlines are authoritative: the alarm runs this, and so does
 * every incoming event before its own move, so a move that arrives after its
 * deadline finds the decision already made.
 */
export const catchUp = Effect.fn("GameRoom.catchUp")(function* (room: RoomState) {
	let current = room
	const moves: Array<RoomMove> = []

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
 * Time the seat's own move earns: an accepted turn action by the active seat
 * after its roll. The clock module ignores it for anything but the turn clock.
 */
const bonusFor = Effect.fn(function* (room: RoomState, seat: SeatId, message: ClientMessage) {
	if (message.kind !== "submit" || "placement" in message.attempt) return 0
	const rules = yield* RoomClocks
	const { kind } = message.attempt

	return Option.exists(mainOf(room), main => main.decision === "turn" && main.seat === seat)
		? rules.actionBonus[kind]
		: 0
})

/**
 * One seat's message as the room handles it: first every room move already
 * due, then the seat's own move against the result. `caught` is the room
 * after those room moves, whether or not the seat's move is accepted.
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
	const caught = yield* catchUp(room)
	const stepped = step({ room: caught.room, seat, message })

	if (Result.isFailure(stepped)) {
		const outcome: Result.Result<RoomState, Rejection> = Result.fail(stepped.failure)

		return { caught, outcome }
	}

	const bonus = yield* bonusFor(caught.room, seat, message)
	const committed = yield* commit(stepped.success, bonus)
	const outcome: Result.Result<RoomState, Rejection> = Result.succeed(committed)

	return { caught, outcome }
})
