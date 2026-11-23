import type { RoomState } from "./room-state"
import { projectSetup, SeatId, type TurnAttempt } from "@settle/game-engine"
import { type DecisionClock, Millis } from "@settle/protocol"
import { Array, Context, Option, Order, Record, Schema } from "effect"

/**
 * The operator's clock rules, in milliseconds. Every decision a seat owes runs
 * against one of these; when it runs out the room acts for the seat.
 */
export type ClockRules = {
	/** One seat's whole initial placement turn: its settlement and its road. */
	readonly placement: number
	/** Before the roll. On expiry the room submits the seat's projected roll. */
	readonly roll: number
	/** The turn after the roll. On expiry the bot plays out the rest of the turn. */
	readonly turn: number
	/** The turn clock never holds more than this after an action adds time. */
	readonly turnCap: number
	readonly robber: number
	readonly victim: number
	/** Each free road from Road Building gets its own clock. */
	readonly freeRoad: number
	/** Fresh for each offer and each counter. On expiry the offer is cancelled. */
	readonly trade: number
	/** One shared window for every seat that owes a discard after a seven. */
	readonly discard: number
	/** The pause between two moves the bot makes in a row. */
	readonly pace: number
	/**
	 * Time an accepted action by the active seat adds to its turn clock. Only
	 * actions the seat chooses on its own turn earn time: building, buying,
	 * playing a card, bank trades, and accepting a trade. Offers, counters, and
	 * closing an offer add nothing, so offering again cannot stretch a turn.
	 * Rolling, ending the turn, and moves a seven or a card forces (discards,
	 * the robber, the victim, free roads, retries) add nothing either. Kept per
	 * kind so an action may later differ.
	 */
	readonly actionBonus: { readonly [Kind in TurnAttempt["kind"]]: number }
}

const bonus = 15_000

/** Production clocks. */
export const defaultClockRules: ClockRules = {
	placement: 180_000,
	roll: 10_000,
	turn: 60_000,
	turnCap: 90_000,
	robber: 10_000,
	victim: 10_000,
	freeRoad: 10_000,
	trade: 10_000,
	discard: 15_000,
	pace: 500,
	actionBonus: {
		"retry-deck": 0,
		"buy-development": bonus,
		"play-knight": bonus,
		"play-road-building": bonus,
		"play-year-of-plenty": bonus,
		"play-monopoly": bonus,
		"free-road": 0,
		roll: 0,
		"propose-trade": 0,
		"counter-trade": 0,
		"accept-trade": bonus,
		"close-trade": 0,
		maritime: bonus,
		"end-turn": 0,
		build: bonus,
		discard: 0,
		"move-robber": 0,
		"choose-victim": 0,
		"retry-theft": 0,
	},
}

const scaleBy = (scale: number) => (value: number) =>
	value === 0 ? 0 : Math.max(1, Math.round(value * scale))

/**
 * Every clock and the bot's pace multiplied by `scale`. Local journeys and
 * tests run with short clocks this way; only the worker's own environment
 * chooses the scale. A scale that is not a positive finite number keeps the
 * production clocks.
 */
export const scaledClockRules = (scale: number): ClockRules => {
	if (!Number.isFinite(scale) || scale <= 0) return defaultClockRules
	const by = scaleBy(scale)

	return {
		placement: by(defaultClockRules.placement),
		roll: by(defaultClockRules.roll),
		turn: by(defaultClockRules.turn),
		turnCap: by(defaultClockRules.turnCap),
		robber: by(defaultClockRules.robber),
		victim: by(defaultClockRules.victim),
		freeRoad: by(defaultClockRules.freeRoad),
		trade: by(defaultClockRules.trade),
		discard: by(defaultClockRules.discard),
		pace: by(defaultClockRules.pace),
		actionBonus: Record.map(defaultClockRules.actionBonus, by),
	}
}

/** The clock rules a room runs with. */
export class RoomClocks extends Context.Service<RoomClocks, ClockRules>()(
	"@settle/server/durable-objects/game-room/clock/RoomClocks",
) {}

/** The seat's own turn-level decision. Sub-decisions pause it; a trade offer runs beside it. */
export const MainDecision = Schema.Literals(["placement", "roll", "turn"])

export type MainDecision = typeof MainDecision.Type

/** A decision inside the turn, with its own clock. */
export const SideDecision = Schema.Literals(["robber", "victim", "free-road", "trade", "discard"])

export type SideDecision = typeof SideDecision.Type

/**
 * Which main decision a clock belongs to. `mark` tells two placement turns of
 * one seat apart (the snake order gives the last seat two in a row); rolls and
 * turns never repeat a seat back to back, so theirs is zero.
 */
export const MainKey = Schema.Struct({ decision: MainDecision, seat: SeatId, mark: Schema.Int })

export type MainKey = typeof MainKey.Type

/**
 * Which sub-decision a clock belongs to. `mark` is the game revision that
 * opened it; a discard window keeps the revision the seven opened, so every
 * owing seat shares one clock, while each offer, counter, and free road opens
 * a fresh one.
 */
export const SideKey = Schema.Struct({ decision: SideDecision, mark: Schema.Int })

export type SideKey = typeof SideKey.Type

export const Timer = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("running"), deadline: Millis }),
	Schema.Struct({ kind: Schema.Literal("paused"), left: Millis }),
])

export type Timer = typeof Timer.Type

/**
 * The room's authoritative clocks, stored with the room. `main` is the
 * current turn-level clock. `side` is the current sub-decision's clock. `bot`
 * replaces `main` once a placement or turn clock ran out: the bot then plays
 * out that decision, one move every `pace`, until the decision changes.
 * `next` is when it moves; none while the seat owes nothing, such as while
 * another seat answers an offer.
 */
export const RoomClock = Schema.Struct({
	main: Schema.Option(Schema.Struct({ key: MainKey, timer: Timer })),
	side: Schema.Option(Schema.Struct({ key: SideKey, deadline: Millis })),
	bot: Schema.Option(Schema.Struct({ key: MainKey, next: Schema.Option(Millis) })),
})

export type RoomClock = typeof RoomClock.Type

/** No clock runs: the lobby, a finished game, or a room not armed yet. */
export const idleClock: RoomClock = { main: Option.none(), side: Option.none(), bot: Option.none() }

const clockEqual = Schema.toEquivalence(RoomClock)

/** True when two clock states differ, such as a stored room's before and after rearming. */
export const clockChanged = ({
	before,
	after,
}: {
	readonly before: RoomClock
	readonly after: RoomClock
}) => !clockEqual(before, after)

const mainEqual = Schema.toEquivalence(MainKey)

const sideEqual = Schema.toEquivalence(SideKey)

export const clockOf = (room: RoomState): RoomClock =>
	room.kind === "lobby" ? idleClock : room.clock

export const withClock = ({
	room,
	clock,
}: {
	readonly room: RoomState
	readonly clock: RoomClock
}): RoomState => (room.kind === "lobby" ? room : { ...room, clock })

/** The turn-level decision the room waits on, if any. */
export const mainOf = (room: RoomState): Option.Option<MainKey> => {
	if (room.kind === "placing") {
		const { progress } = projectSetup(room.setup)

		return progress.kind === "complete"
			? Option.none()
			: Option.some({
					decision: "placement",
					seat: progress.seat,
					mark: Math.floor(room.setup.placements.length / 2),
				})
	}

	if (room.kind !== "playing" || room.game.progress.kind !== "running") return Option.none()
	const { turn } = room.game.progress

	return Option.some({
		decision: turn.timing.kind === "before-roll" ? "roll" : "turn",
		seat: turn.seat,
		mark: 0,
	})
}

/** The sub-decision the room waits on, with the seats that owe it. */
export const sideOf = (
	room: RoomState,
): Option.Option<{ readonly key: SideKey; readonly seats: ReadonlyArray<SeatId> }> => {
	if (room.kind !== "playing" || room.game.progress.kind !== "running") return Option.none()
	const { game } = room
	const { activity, turn } = room.game.progress

	const own = (decision: SideDecision) =>
		Option.some({ key: { decision, mark: game.revision }, seats: [turn.seat] })

	switch (activity.kind) {
		case "ready":
			return Option.map(activity.offer, offer => ({
				key: { decision: "trade", mark: game.revision },
				seats: [offer.to],
			}))
		case "discarding":
			return Option.some({
				key: { decision: "discard", mark: activity.window.opened },
				seats: activity.window.owing,
			})
		case "moving-robber":
			return own("robber")
		case "choosing-victim":
			return own("victim")
		case "free-roads":
			return own("free-road")
		default:
			// Draws resolve inside the event that starts them, so no stored room waits on one.
			return Option.none()
	}
}

const mainBudget = (rules: ClockRules, decision: MainDecision) => rules[decision]

const sideBudget = (rules: ClockRules, decision: SideDecision) =>
	decision === "free-road" ? rules.freeRoad : rules[decision]

const left = (timer: Timer, now: number) =>
	timer.kind === "paused" ? timer.left : Math.max(0, timer.deadline - now)

/**
 * Brings the clocks in line with `room` at `now`. A decision that continues
 * keeps its clock; a new one starts fresh. The turn clock is paused while a
 * sub-decision other than a trade offer runs, and `bonus` (milliseconds an
 * accepted action by the active seat earned) is added to it up to the cap.
 * `moved` is true after an accepted transition: a bot playing out a turn then
 * waits one `pace` before its next move. Rearming an unchanged room with
 * `moved` false changes nothing, so it is safe on every load.
 */
export const reconcile = ({
	room,
	clock,
	now,
	rules,
	moved,
	bonus,
}: {
	readonly room: RoomState
	readonly clock: RoomClock
	readonly now: number
	readonly rules: ClockRules
	readonly moved: boolean
	readonly bonus: number
}): RoomClock => {
	const main = mainOf(room)

	if (Option.isNone(main)) return idleClock
	const side = sideOf(room)
	const same = (key: MainKey) => mainEqual(key, main.value)

	const armSide = (current: { readonly key: SideKey }) =>
		Option.match(
			Option.filter(clock.side, stored => sideEqual(stored.key, current.key)),
			{
				onNone: () => ({
					key: current.key,
					deadline: now + sideBudget(rules, current.key.decision),
				}),
				onSome: stored => stored,
			},
		)

	const bot = Option.filter(clock.bot, playing => same(playing.key))

	if (Option.isSome(bot)) {
		const { seat } = bot.value.key

		return {
			main: Option.none(),
			// The bot answers its own seat's sub-decisions at its pace; only another seat's run a clock.
			side: Option.map(
				Option.filter(side, current => !Array.every(current.seats, owing => owing === seat)),
				armSide,
			),
			bot: Option.some({
				key: bot.value.key,
				next: moved ? Option.some(now + rules.pace) : bot.value.next,
			}),
		}
	}

	const stored = Option.filter(clock.main, ({ key }) => same(key))

	const remaining = Option.match(stored, {
		onNone: () => mainBudget(rules, main.value.decision),
		onSome: ({ timer }) => {
			const before = left(timer, now)

			return main.value.decision === "turn" && bonus > 0
				? Math.max(before, Math.min(before + bonus, rules.turnCap))
				: before
		},
	})

	const paused = Option.exists(side, current => current.key.decision !== "trade")

	// A running clock nothing extended keeps its deadline, even one already past.
	const kept = Option.filter(
		stored,
		({ timer }) => !paused && timer.kind === "running" && left(timer, now) === remaining,
	)

	return {
		main: Option.some({
			key: main.value,
			timer: Option.match(kept, {
				onSome: ({ timer }) => timer,
				onNone: (): Timer =>
					paused
						? { kind: "paused", left: remaining }
						: { kind: "running", deadline: now + remaining },
			}),
		}),
		side: Option.map(side, armSide),
		bot: Option.none(),
	}
}

/** What is due next and when. */
export type Due = { readonly at: number; readonly which: "main" | "side" | "bot" }

const dueOrder = Order.mapInput(Order.Number, (due: Due) => due.at)

/**
 * The earliest moment the room must act on its own. A turn clock that runs
 * out together with an offer's clock goes first; it cancels the offer itself.
 */
export const dueOf = (clock: RoomClock): Option.Option<Due> =>
	Array.head(
		Array.sort(
			[
				...Option.toArray(
					Option.flatMap(clock.main, ({ timer }) =>
						timer.kind === "running"
							? Option.some<Due>({ at: timer.deadline, which: "main" })
							: Option.none(),
					),
				),
				...Option.toArray(
					Option.map(clock.side, ({ deadline }): Due => ({ at: deadline, which: "side" })),
				),
				...Option.toArray(
					Option.flatMap(clock.bot, ({ next }) =>
						Option.map(next, (at): Due => ({ at, which: "bot" })),
					),
				),
			],
			dueOrder,
		),
	)

/** The public clocks of `room` at `now`, the decision on screen first. */
export const publicClocks = ({
	room,
	now,
}: {
	readonly room: RoomState
	readonly now: number
}): ReadonlyArray<DecisionClock> => {
	const clock = clockOf(room)

	const sideClock = Option.flatMap(clock.side, ({ key, deadline }) =>
		Option.map(
			Option.filter(sideOf(room), current => sideEqual(current.key, key)),
			({ seats }): DecisionClock => ({
				decision: key.decision,
				seats,
				timer: { kind: "running", deadline, left: Math.max(0, deadline - now) },
			}),
		),
	)

	const botClock = Option.map(clock.bot, ({ key }): DecisionClock => ({
		decision: key.decision,
		seats: [key.seat],
		timer: { kind: "bot" },
	}))

	const mainClock = Option.map(clock.main, ({ key, timer }): DecisionClock => ({
		decision: key.decision,
		seats: [key.seat],
		timer:
			timer.kind === "paused"
				? timer
				: { kind: "running", deadline: timer.deadline, left: left(timer, now) },
	}))

	return [...Option.toArray(sideClock), ...Option.toArray(botClock), ...Option.toArray(mainClock)]
}
