import type { RoomState } from "./room-state"
import { projectSetup, SeatId, type TradeOffer, type TurnAttempt } from "@settle/game-engine"
import { type DecisionClock, Millis } from "@settle/protocol"
import { Array, Context, Effect, Number as Num, Option, Order, Record, Schema } from "effect"

type RoomAtTime = {
	readonly room: RoomState
	readonly now: number
}

type RoomWithClock = {
	readonly room: RoomState
	readonly clock: RoomClock
}

type PendingSide = {
	readonly key: SideKey
	readonly seats: ReadonlyArray<SeatId>
}

/**
 * The operator's clock rules, in milliseconds. Every decision a seat owes runs
 * against one of these; when it runs out the room acts for the seat.
 */
export type ClockRules = {
	/** One seat's whole initial placement turn: its settlement and its road. */
	readonly placement: number
	/** Before the roll. On expiry the room submits the seat's projected roll. */
	readonly roll: number
	/**
	 * What each second of the table's turn timer lasts. The timer starts after
	 * the roll. On expiry the room ends the turn.
	 */
	readonly turnSecond: number
	/** After an action adds time, the turn clock never holds more than this above the timer. */
	readonly turnExtra: number
	readonly robber: number
	readonly victim: number
	/** Each free road from Road Building gets its own clock. */
	readonly freeRoad: number
	/** Fresh for each offer and each replacement. On expiry the offer is cancelled. */
	readonly trade: number
	/** One shared window for every seat that owes a discard after a seven. */
	readonly discard: number
	/** The bot's pause before a routine move, such as a roll, ending its turn, or answering an offer. */
	readonly pace: number
	/** The bot's pause before a move a person would think about, such as a build or the robber. */
	readonly think: number
	/**
	 * How long a bot's own offer stays open before the bot decides on the answers
	 * to it. It then acts a `pace` later. Shorter than `trade`.
	 */
	readonly hearing: number
	/** How long a room nobody is connected to stays open. Then the room is deleted. */
	readonly cleanup: number
	/**
	 * Time an accepted action by the active seat adds to its turn clock. Only
	 * actions the seat chooses on its own turn earn time: building, buying,
	 * playing a card, bank trades, and confirming a trade. Offers, responses,
	 * and closing an offer add nothing, so offering again cannot stretch a turn.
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
	turnSecond: 1_000,
	turnExtra: 30_000,
	robber: 10_000,
	victim: 10_000,
	freeRoad: 10_000,
	trade: 15_000,
	discard: 15_000,
	pace: 750,
	think: 1_500,
	hearing: 5_000,
	cleanup: 3_600_000,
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
		"respond-trade": 0,
		"confirm-trade": bonus,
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

/** Every kind of move the room can make for a seat. */
export type MoveKind = TurnAttempt["kind"] | "place-settlement" | "place-road"

type Deliberation = "pace" | "think"

/** Which pause the bot takes before each kind of move. */
const deliberation = {
	roll: "pace",
	"end-turn": "pace",
	"close-trade": "pace",
	"retry-deck": "pace",
	"retry-theft": "pace",
	"place-settlement": "think",
	"place-road": "think",
	build: "think",
	"free-road": "think",
	"buy-development": "think",
	"play-knight": "think",
	"play-road-building": "think",
	"play-year-of-plenty": "think",
	"play-monopoly": "think",
	maritime: "think",
	discard: "think",
	"move-robber": "think",
	"choose-victim": "think",
	"propose-trade": "think",
	"respond-trade": "pace",
	"confirm-trade": "pace",
} as const satisfies { readonly [Kind in MoveKind]: Deliberation }

const scaleBy = (scale: number) => (value: number) =>
	value === 0 ? 0 : Math.max(1, Math.round(value * scale))

/**
 * Every clock and the bot's pauses multiplied by `scale`. Local journeys and
 * tests run with short clocks this way; only the worker's own environment
 * chooses the scale. A scale that is not a positive finite number keeps the
 * production clocks.
 */
export const scaledClockRules = (scale: number): ClockRules => {
	if (!Number.isFinite(scale) || scale <= 0) return defaultClockRules
	const by = scaleBy(scale)
	const { actionBonus, ...clocks } = defaultClockRules

	return { ...Record.map(clocks, by), actionBonus: Record.map(actionBonus, by) }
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
 * opened it; a discard window keeps the revision the seven opened, an open
 * trade keeps its `openedRevision` across responses, and each replacement or
 * free road opens a fresh one.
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
 * current turn-level clock. `side` is the current sub-decision's clock while
 * a present player owes it. `bot` replaces `main` once a placement clock ran
 * out, or whenever a bot seat or an absent seat owes the main decision: the
 * bot then plays out that decision, one move at a time, until the decision
 * changes. `next` is when it wakes; none while the seat owes nothing, such as
 * while another seat answers an offer. It first wakes after one `pace` and
 * decides; a move that takes more thought waits once more, and `considered` is
 * true from then on. Rooms stored before it have not waited. `opened` is when
 * the offer the seat has open was made. `asked` is the seats the bot has
 * offered a trade to this turn: it asks each at most once, so its turn ends.
 * Rooms stored before it have asked none. `standIn` is when the bot next
 * answers a sub-decision a bot seat or an absent seat owes outside its own
 * turn, a discard or a reply to an offer, or the room next declines an offer
 * for a seat that blocks it. `idle` counts, for each player, the
 * turns of theirs that began since they last did anything; a seat not listed
 * has none. Rooms stored before it start counting from their next turn.
 */
export const RoomClock = Schema.Struct({
	main: Schema.Option(Schema.Struct({ key: MainKey, timer: Timer })),
	side: Schema.Option(Schema.Struct({ key: SideKey, deadline: Millis })),
	bot: Schema.Option(
		Schema.Struct({
			key: MainKey,
			next: Schema.Option(Millis),
			asked: Schema.Array(SeatId).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
			considered: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
			opened: Schema.Option(Millis).pipe(Schema.withDecodingDefaultKey(Effect.succeedNone)),
		}),
	),
	standIn: Schema.Option(Millis),
	idle: Schema.Array(Schema.Struct({ seat: SeatId, turns: Schema.Int })).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
})

export type RoomClock = typeof RoomClock.Type

const { standIn: _standIn, idle: _idle, ...legacyClockFields } = RoomClock.fields

/** Layout 4 clocks, from before absent seats. They load with no stand-in and nobody idle. */
export const LegacyRoomClock = Schema.Struct(legacyClockFields)

/** No clock runs: the lobby, a finished game, or a room not armed yet. */
export const idleClock: RoomClock = {
	main: Option.none(),
	side: Option.none(),
	bot: Option.none(),
	standIn: Option.none(),
	idle: [],
}

const clockEqual = Schema.toEquivalence(RoomClock)

type ClockComparison = {
	readonly before: RoomClock
	readonly after: RoomClock
}

/** True when two clock states differ, such as a stored room's before and after rearming. */
export const clockChanged = ({ before, after }: ClockComparison) => !clockEqual(before, after)

type RoomComparison = {
	readonly before: RoomState
	readonly after: RoomState
}

/**
 * True when all that differs between two rooms is when the bot playing out a
 * turn wakes next. No view shows that. A seat never becomes absent without a
 * new version or a change of the main clock.
 */
export const onlyBotWaits = ({ before, after }: RoomComparison) =>
	before.version === after.version &&
	!clockChanged({
		before: { ...clockOf(before), bot: clockOf(after).bot },
		after: clockOf(after),
	})

const mainEqual = Schema.toEquivalence(MainKey)

const sideEqual = Schema.toEquivalence(SideKey)

export const clockOf = (room: RoomState): RoomClock =>
	room.kind === "lobby" ? idleClock : room.clock

/**
 * The players' seats the bot plays because their player went idle, in seat
 * order. Only placing and playing rooms have any. This is about the player who
 * is away: their sockets, messages, and rejoining. For the seats whose
 * decisions the bot makes, use {@link playedByBot}.
 */
export const absentOf = (room: RoomState): ReadonlyArray<SeatId> =>
	room.kind === "lobby" ? [] : room.absent

/** The seats the host gave to bots, in seat order. A bot seat is never absent. */
export const botsOf = (room: RoomState): ReadonlyArray<SeatId> =>
	Array.filter(SeatId.literals, id =>
		Array.some(room.seats, ({ kind, seat }) => kind === "bot" && seat === id),
	)

/**
 * Every seat whose decisions the bot makes: the bot seats, for the whole game,
 * and the absent seats, until their player joins again.
 */
export const playedByBot = (room: RoomState): ReadonlyArray<SeatId> => [
	...botsOf(room),
	...absentOf(room),
]

type SeatInRoom = {
	readonly room: RoomState
	readonly seat: SeatId
}

/** The seats whose trade offers the room declines for `seat`. A bot blocks nobody. */
export const blockedBy = ({ room, seat }: SeatInRoom): ReadonlyArray<SeatId> =>
	Array.flatMap(room.seats, taken =>
		taken.kind === "player" && taken.seat === seat ? taken.blocked : [],
	)

/** The trade offer on the table, if there is one. */
export const openOffer = (room: RoomState): Option.Option<TradeOffer> =>
	room.kind === "playing" &&
	room.game.progress.kind === "running" &&
	room.game.progress.activity.kind === "ready"
		? room.game.progress.activity.offer
		: Option.none()

/** Whether the room is about to decline the open offer for `seat`, which blocks the seat that made it. */
export const blocksOffer = ({ room, seat }: SeatInRoom): boolean =>
	Option.exists(
		openOffer(room),
		({ from, responses }) =>
			blockedBy({ room, seat }).includes(from) &&
			Array.some(responses, entry => entry.seat === seat && entry.response.kind === "pending"),
	)

type WithAbsentInput = {
	readonly room: RoomState
	readonly absent: ReadonlyArray<SeatId>
}

export const withAbsent = ({ room, absent }: WithAbsentInput): RoomState =>
	room.kind === "lobby"
		? room
		: { ...room, absent: Array.filter(SeatId.literals, seat => absent.includes(seat)) }

/**
 * A player who does nothing for this many of their own turns in a row is
 * absent. A placement turn is long, so one is enough; a turn in play is short.
 */
export const idleTurnLimit = { placement: 1, turn: 2 } as const

type IdleTurnsInput = {
	readonly clock: RoomClock
	readonly seat: SeatId
}

/** How many of `seat`'s turns have begun since its player last did anything. */
export const idleTurns = ({ clock, seat }: IdleTurnsInput) =>
	Array.findFirst(clock.idle, idle => idle.seat === seat).pipe(
		Option.match({ onNone: () => 0, onSome: ({ turns }) => turns }),
	)

export const withClock = ({ room, clock }: RoomWithClock): RoomState =>
	room.kind === "lobby" ? room : { ...room, clock }

const without = (clock: RoomClock, seat: SeatId) =>
	Array.filter(clock.idle, idle => idle.seat !== seat)

/** `room` after `seat`'s player did something, on any turn. Unchanged when they were not idle. */
export const markActive = ({ room, seat }: SeatInRoom): RoomState => {
	const clock = clockOf(room)

	return idleTurns({ clock, seat }) === 0
		? room
		: withClock({ room, clock: { ...clock, idle: without(clock, seat) } })
}

/** `clock` with every deadline `by` milliseconds later. A paused timer already holds its time left. */
const shifted = (clock: RoomClock, by: number): RoomClock => ({
	...clock,
	main: Option.map(clock.main, ({ key, timer }) => ({
		key,
		timer: timer.kind === "running" ? { ...timer, deadline: timer.deadline + by } : timer,
	})),
	side: Option.map(clock.side, ({ key, deadline }) => ({ key, deadline: deadline + by })),
	bot: Option.map(clock.bot, playing => ({
		...playing,
		next: Option.map(playing.next, at => at + by),
		opened: Option.map(playing.opened, at => at + by),
	})),
	standIn: Option.map(clock.standIn, at => at + by),
})

/**
 * The room with nobody connected since `now`. Its clocks stand still until
 * `resume`. A room already paused keeps its time, so its hour never restarts.
 */
export const pause = ({ room, now }: RoomAtTime): RoomState =>
	Option.isSome(room.emptySince) ? room : { ...room, emptySince: Option.some(now) }

/**
 * The room with somebody connected again. Every deadline moves later by the
 * time the room was empty, so each clock continues with exactly the time it
 * had left. A room that was not paused is returned unchanged.
 */
export const resume = ({ room, now }: RoomAtTime): RoomState =>
	Option.match(room.emptySince, {
		onNone: () => room,
		onSome: since =>
			withClock({
				room: { ...room, emptySince: Option.none() },
				clock: shifted(clockOf(room), Math.max(0, now - since)),
			}),
	})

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
export const sideOf = (room: RoomState): Option.Option<PendingSide> => {
	if (room.kind !== "playing" || room.game.progress.kind !== "running") return Option.none()
	const { game } = room
	const { activity, turn } = room.game.progress

	const own = (decision: SideDecision) =>
		Option.some({ key: { decision, mark: game.revision }, seats: [turn.seat] })

	switch (activity.kind) {
		case "ready":
			return Option.map(activity.offer, offer => {
				const pending = Array.map(
					Array.filter(offer.responses, ({ response }) => response.kind === "pending"),
					({ seat }) => seat,
				)

				return {
					key: { decision: "trade", mark: offer.openedRevision },
					seats: [...pending, offer.from],
				}
			})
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

/** How long a turn of `room` starts with, by the timer its host chose. */
export const turnBudget = (rules: ClockRules) => (room: RoomState) =>
	room.settings.turnSeconds * rules.turnSecond

/** A fresh clock for a turn-level decision of `room`. */
export const mainBudget = (rules: ClockRules) => (room: RoomState) => (decision: MainDecision) =>
	decision === "turn" ? turnBudget(rules)(room) : rules[decision]

/** A fresh clock for a sub-decision. */
export const sideBudget = (rules: ClockRules) => (decision: SideDecision) =>
	decision === "free-road" ? rules.freeRoad : rules[decision]

const left = (timer: Timer, now: number) =>
	timer.kind === "paused" ? timer.left : Math.max(0, timer.deadline - now)

type BotPlaysInput = {
	readonly room: RoomState
	readonly clock: RoomClock
	readonly main: MainKey
}

/**
 * Whether the bot plays the main decision of `room`: its placement clock ran
 * out and the bot is playing it out, or the bot plays the seat that owes it.
 */
const botPlays = ({ room, clock, main }: BotPlaysInput) =>
	Option.exists(clock.bot, playing => mainEqual(playing.key, main)) ||
	playedByBot(room).includes(main.seat)

/**
 * True when an open trade has an answer the offeror can confirm or every seat
 * has answered so the offeror can close it. While seats are still pending and
 * none has accepted or countered, a bot offeror waits.
 */
const tradeWaitsOnOfferor = (room: RoomState): boolean => {
	if (room.kind !== "playing" || room.game.progress.kind !== "running") return false
	const { activity } = room.game.progress

	if (activity.kind !== "ready" || Option.isNone(activity.offer)) return false
	const { responses } = activity.offer.value

	return (
		Array.some(
			responses,
			({ response }) => response.kind === "accepted" || response.kind === "countered",
		) || Array.every(responses, ({ response }) => response.kind !== "pending")
	)
}

/**
 * The seats the room answers a sub-decision for outside a playout: the ones the
 * bot plays, which owe a discard or a reply to an offer, and the ones that block
 * the offer they owe a reply to. The seat the bot plays out answers its own
 * sub-decisions as part of that playout.
 */
export const standInSeats = ({ room, clock }: RoomWithClock): ReadonlyArray<SeatId> => {
	const main = mainOf(room)
	const played = playedByBot(room)

	const playedOut = (seat: SeatId) =>
		Option.exists(main, key => key.seat === seat && botPlays({ room, clock, main: key }))

	return Option.match(sideOf(room), {
		onNone: () => [],
		onSome: ({ seats }) =>
			Array.filter(
				seats,
				seat => blocksOffer({ room, seat }) || (played.includes(seat) && !playedOut(seat)),
			),
	})
}

type ThinksUntilInput = {
	readonly kind: MoveKind
	/** When the bot woke, one `pace` after the decision arrived. */
	readonly woke: number
	readonly rules: ClockRules
}

/** When the bot playing out a turn makes a move of `kind`. */
export const thinksUntil = ({ kind, woke, rules }: ThinksUntilInput): number =>
	woke - rules.pace + rules[deliberation[kind]]

type ReconcileInput = {
	readonly room: RoomState
	readonly clock: RoomClock
	readonly now: number
	readonly rules: ClockRules
	readonly moved: boolean
	readonly bonus: number
}

/**
 * Brings the clocks in line with `room` at `now`. A decision that continues
 * keeps its clock; a new one starts fresh. The turn clock is paused while a
 * sub-decision other than a trade offer runs, and `bonus` (milliseconds an
 * accepted action by the active seat earned) is added to it up to the cap.
 * `moved` is true after an accepted transition: a bot playing out a turn then
 * waits one `pace` before it decides its next move. Rearming an unchanged room with
 * `moved` false changes nothing, so it is safe on every load.
 *
 * A bot seat or an absent seat never runs a clock: the bot plays its main
 * decision as a playout, and answers its discards one `think` and its offer
 * replies one `pace` after they arrive. It acts on the answers to its own offer
 * no sooner than `hearing` and a `pace` after it made it. A sub-decision only those seats owe runs no clock; one
 * present players also owe keeps its clock for them.
 *
 * A placement turn or a roll that a transition brings up is a new turn of that
 * seat, so it adds one to the seat's `idle` count until its player acts.
 */
export const reconcile = ({ room, clock, now, rules, moved, bonus }: ReconcileInput): RoomClock => {
	const main = mainOf(room)

	if (Option.isNone(main)) return idleClock
	const side = sideOf(room)
	const played = playedByBot(room)
	const same = (key: MainKey) => mainEqual(key, main.value)
	const bot = botPlays({ room, clock, main: main.value })

	// Seats the bot answers for: the ones it plays, and the seat whose main decision it plays out.
	const covered = (seat: SeatId) => played.includes(seat) || (bot && seat === main.value.seat)

	const armSide = (current: PendingSide) =>
		clock.side.pipe(
			Option.filter(stored => sideEqual(stored.key, current.key)),
			Option.getOrElse(() => ({
				key: current.key,
				deadline: now + sideBudget(rules)(current.key.decision),
			})),
		)

	// A sub-decision runs a clock only while some seat the bot does not answer for owes it.
	const sideClock = side.pipe(
		Option.filter(current => !Array.every(current.seats, covered)),
		Option.map(armSide),
	)

	const standInPause = Option.exists(side, ({ key }) => key.decision === "trade")
		? rules.pace
		: rules.think

	// A stand-in keeps the time it is due; a move it has made, or a first one, waits its pause.
	const standIn = Array.isReadonlyArrayNonEmpty(standInSeats({ room, clock }))
		? clock.standIn.pipe(
				Option.filter(at => !moved || at > now),
				Option.getOrElse(() => now + standInPause),
				Option.some,
			)
		: Option.none<number>()

	const continues =
		Option.exists(clock.main, ({ key }) => same(key)) ||
		Option.exists(clock.bot, ({ key }) => same(key))

	const begins = moved && main.value.decision !== "turn" && !continues
	const { seat } = main.value

	const idle =
		begins && !played.includes(seat)
			? [...without(clock, seat), { seat, turns: idleTurns({ clock, seat }) + 1 }]
			: clock.idle

	if (bot) {
		const playing = Option.filter(clock.bot, stored => same(stored.key))

		// The seat owes its main decision unless a sub-decision it does not owe is open, such as
		// another seat's discard, or its own open offer while respondents are pending and none has
		// accepted or countered yet; the bot then sleeps until the next transition wakes it.
		const owes = Option.match(side, {
			onNone: () => true,
			onSome: current =>
				current.key.decision === "trade"
					? current.seats.includes(main.value.seat) && tradeWaitsOnOfferor(room)
					: current.seats.includes(main.value.seat),
		})

		const opened = Option.filter(openOffer(room), ({ from }) => from === main.value.seat).pipe(
			Option.map(() =>
				playing.pipe(
					Option.flatMap(stored => stored.opened),
					Option.getOrElse(() => now),
				),
			),
		)

		const wakes =
			rules.pace +
			Option.match(opened, { onNone: () => now, onSome: at => Math.max(now, at + rules.hearing) })

		return {
			main: Option.none(),
			side: sideClock,
			bot: Option.some({
				opened,
				key: main.value,
				asked: Option.match(playing, { onNone: () => [], onSome: stored => stored.asked }),
				considered: !moved && Option.exists(playing, stored => stored.considered),
				next: !owes
					? Option.none()
					: Option.match(playing, {
							onNone: () => Option.some(wakes),
							onSome: stored => (moved ? Option.some(wakes) : stored.next),
						}),
			}),
			standIn,
			idle,
		}
	}

	const stored = Option.filter(clock.main, ({ key }) => same(key))

	const remaining = Option.match(stored, {
		onNone: () => mainBudget(rules)(room)(main.value.decision),
		onSome: ({ timer }) => {
			const before = left(timer, now)

			return main.value.decision === "turn" && bonus > 0
				? before +
						Num.clamp(turnBudget(rules)(room) + rules.turnExtra - before, {
							minimum: 0,
							maximum: bonus,
						})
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
		side: sideClock,
		bot: Option.none(),
		standIn,
		idle,
	}
}

/** What is due next and when. */
export type Due = { readonly at: number; readonly which: "main" | "side" | "bot" | "stand" }

const dueOrder = Order.mapInput(Order.Number, (due: Due) => due.at)

/**
 * The earliest deadline of a running room's clocks. A turn clock that runs
 * out together with an offer's clock goes first; it cancels the offer itself.
 */
export const dueOf = (clock: RoomClock): Option.Option<Due> =>
	Array.head(
		Array.sort(
			Array.getSomes([
				Option.flatMap(clock.main, ({ timer }) =>
					timer.kind === "running"
						? Option.some<Due>({ at: timer.deadline, which: "main" })
						: Option.none(),
				),
				Option.map(clock.side, ({ deadline }): Due => ({ at: deadline, which: "side" })),
				Option.flatMap(clock.bot, ({ next }) =>
					Option.map(next, (at): Due => ({ at, which: "bot" })),
				),
				Option.map(clock.standIn, (at): Due => ({ at, which: "stand" })),
			]),
			dueOrder,
		),
	)

type WakeOfInput = {
	readonly room: RoomState
	readonly rules: ClockRules
}

/**
 * When the room must wake by itself: at its earliest deadline, or, while
 * nobody is connected, only when its time to be deleted comes.
 */
export const wakeOf = ({ room, rules }: WakeOfInput): Option.Option<number> =>
	Option.match(room.emptySince, {
		onNone: () => Option.map(dueOf(clockOf(room)), ({ at }) => at),
		onSome: since => Option.some(since + rules.cleanup),
	})

/** The public clocks of `room` at `now`, the decision on screen first. */
export const publicClocks = ({ room, now }: RoomAtTime): ReadonlyArray<DecisionClock> => {
	const clock = clockOf(room)

	const sideClock = Option.flatMap(clock.side, ({ key, deadline }) =>
		sideOf(room).pipe(
			Option.filter(current => sideEqual(current.key, key)),
			Option.map(({ seats }): DecisionClock => ({
				decision: key.decision,
				seats,
				timer: { kind: "running", deadline, left: Math.max(0, deadline - now) },
			})),
		),
	)

	// A sub-decision only seats the bot plays owe runs no clock; the bot answers it.
	const standing = standInSeats({ room, clock })

	const standInClock =
		Option.isNone(sideClock) &&
		Option.isSome(clock.standIn) &&
		Array.isReadonlyArrayNonEmpty(standing)
			? Option.map(sideOf(room), ({ key }): DecisionClock => ({
					decision: key.decision,
					seats: standing,
					timer: { kind: "bot" },
				}))
			: Option.none<DecisionClock>()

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

	return Array.getSomes([sideClock, standInClock, botClock, mainClock])
}

type ClocksForInput = RoomAtTime & { readonly viewer: SeatId }

/**
 * The public clocks as `viewer` gets them. A seat whose block answers the open
 * offer does not owe that answer itself. Only its own player learns so: to the
 * others it looks like any seat that has yet to answer.
 */
export const clocksFor = ({ room, now, viewer }: ClocksForInput): ReadonlyArray<DecisionClock> => {
	const clocks = publicClocks({ room, now })

	return blocksOffer({ room, seat: viewer })
		? Array.map(clocks, clock =>
				clock.decision === "trade"
					? { ...clock, seats: Array.filter(clock.seats, seat => seat !== viewer) }
					: clock,
			)
		: clocks
}
