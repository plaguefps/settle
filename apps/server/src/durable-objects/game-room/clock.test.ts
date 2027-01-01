import { decide } from "@settle/bots"
import {
	type DevelopmentCard,
	Game,
	type SeatId,
	type SetupAttempt,
	type TurnAttempt,
} from "@settle/game-engine"
import { createBaseBoard, Resource } from "@settle/game-model"
import { standardColors, type ClientMessage, LastAction, standardSettings } from "@settle/protocol"
import { Array, Clock, Effect, Layer, Option, Random, Record, Result, String as Str } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import { guest } from "../../auth/profile"
import {
	absentOf,
	blockedBy,
	botsOf,
	clockChanged,
	clockOf,
	clocksFor,
	defaultClockRules,
	dueOf,
	idleClock,
	idleTurns,
	mainOf,
	pause,
	publicClocks,
	resume,
	RoomClocks,
	scaledClockRules,
	sideOf,
	wakeOf,
	withAbsent,
	withClock,
} from "./clock"
import {
	claimSeat,
	createRoom,
	Entropy,
	readStored,
	type RoomState,
	socketFate,
	step,
	viewFor,
	writeStored,
} from "./room-state"
import { admit, arm, Bot, botView, catchUp, handle, heuristicBot, type RoomMove } from "./timeouts"

/**
 * Decision clocks through the same functions a `GameRoom` event and alarm run:
 * `handle` for a seat's message and `catchUp` for the alarm. Time is Effect's
 * `TestClock`, so no test waits; `alarm` jumps to the room's earliest deadline,
 * exactly where the Durable Object's one alarm would be set.
 */

const board = await Effect.runPromise(createBaseBoard({ seed: 41 }))

const hashOf = (seat: SeatId) => Str.padStart(64, "0")(Str.toLowerCase(seat))

const zero = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const hand = (cards: Partial<Record<Resource, number>>) => ({ ...zero, ...cards })

const one = (resource: Resource) => hand({ [resource]: 1 })

const rules = defaultClockRules

/** Die face indices the next draws take, front first; once empty every draw takes zero. */
const draws: number[] = []

/** A roll of 3 + 4 for the next two dice. */
const scriptSeven = () => draws.push(2, 3)

const entropy = Layer.succeed(Entropy, {
	below: () => Effect.sync(() => draws.shift() ?? 0),
})

const run = <A>(effect: Effect.Effect<A, never, Entropy | RoomClocks | Bot>): Promise<A> => {
	draws.length = 0

	return Effect.runPromise(
		effect.pipe(
			Effect.provide([entropy, Layer.succeed(RoomClocks, rules), heuristicBot, TestClock.layer()]),
			// The bot picks at random among moves about equally good.
			Random.withSeed(3),
		),
	)
}

let nextId = 1

const submit = (attempt: SetupAttempt | TurnAttempt): ClientMessage => ({
	kind: "submit",
	id: nextId++,
	attempt,
})

/** A seat's own move, which must be accepted and must find no room move due before it. */
const human = Effect.fn(function* (room: RoomState, seat: SeatId, message: ClientMessage) {
	const { caught, outcome } = yield* handle({ room, seat, message })
	expect(caught.moves).toEqual([])

	// A fixture move the room rejects must fail the suite.
	if (Result.isFailure(outcome))
		throw new Error(`Rejected ${seat} move`, { cause: outcome.failure })

	return outcome.success
})

const play = (room: RoomState, seat: SeatId, attempt: SetupAttempt | TurnAttempt) =>
	human(room, seat, submit(attempt))

/** What the bot would do for `seat`, used to make a seat's own legal move quickly. Players trade nothing. */
const choice = Effect.fn(function* (room: RoomState, seat: SeatId) {
	const attempt = yield* decide(botView({ room, seat }))

	return Option.getOrThrow(attempt)
})

/**
 * Jumps to the room's earliest deadline and runs the alarm there. A bot that
 * wakes and takes longer over its move gets that time too.
 */
const alarm = Effect.fn(function* (room: RoomState) {
	const due = Option.getOrThrow(dueOf(clockOf(room)))
	yield* TestClock.setTime(due.at)
	const woken = yield* catchUp(room)
	const { bot } = clockOf(woken.room)

	if (woken.moves.length > 0 || !Option.exists(bot, ({ considered }) => considered)) return woken
	yield* TestClock.setTime(Option.getOrThrow(dueOf(clockOf(woken.room))).at)

	return yield* catchUp(woken.room)
})

const at = (time: number) => TestClock.setTime(time)

const now = Clock.currentTimeMillis

const turnOf = (room: RoomState, seat: SeatId) => {
	const view = viewFor({ room, viewer: seat })

	// Every caller expects a playing room.
	if (view.kind !== "playing") throw new Error("Expected a playing view")

	return view.view.turn
}

const lobbyOf = (seats: ReadonlyArray<SeatId>) =>
	Array.reduce(
		seats.slice(1),
		createRoom({
			board,
			colors: standardColors,
			settings: standardSettings,
			hash: hashOf("A"),
			sender: guest,
		}),
		(room, seat) =>
			Result.getOrThrow(claimSeat({ room, hash: hashOf(seat), held: [], sender: guest })).room,
	)

/** A started room: the host starts it at the current time. */
const started = (seats: ReadonlyArray<SeatId>) =>
	human(lobbyOf(seats), "A", { kind: "start", id: nextId++, settings: standardSettings })

/** Placement finished by each seat's own quick moves, so play starts with seat A to roll. */
const placed = Effect.fn(function* (seats: ReadonlyArray<SeatId>) {
	let room = yield* started(seats)

	while (room.kind === "placing") {
		const seat = Option.getOrThrow(mainOf(room)).seat
		const attempt = yield* choice(room, seat)
		room = yield* play(room, seat, attempt)
	}

	return room
})

/** The room with each listed seat's hand replaced. Hands stay within the bank. */
const rig = (room: RoomState, hands: Partial<Record<SeatId, typeof zero>>): RoomState => {
	// Every caller rigs a playing room.
	if (room.kind !== "playing") throw new Error("Expected a playing room")

	return {
		...room,
		game: Game.make({
			...room.game,
			seats: Array.map(room.game.seats, seat => ({ ...seat, hand: hands[seat.id] ?? seat.hand })),
		}),
	}
}

/** Moves one card from the deck into `seat`'s playable development cards. */
const deal = (room: RoomState, seat: SeatId, card: DevelopmentCard): RoomState => {
	// Every caller deals in a running game.
	if (room.kind !== "playing" || room.game.progress.kind !== "running")
		throw new Error("Expected a running game")
	const { progress } = room.game
	const index = progress.remaining.indexOf(card)

	return {
		...room,
		game: Game.make({
			...room.game,
			progress: { ...progress, remaining: Array.remove(progress.remaining, index) },
			seats: Array.map(room.game.seats, each =>
				each.id === seat
					? {
							...each,
							development: { ...each.development, ready: [...each.development.ready, card] },
						}
					: each,
			),
		}),
	}
}

const rolled = Effect.fn(function* (room: RoomState) {
	const turn = turnOf(room, "A")

	// Play starts with seat A before its roll.
	if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")

	return yield* play(room, "A", turn.roll)
})

const mainTimer = (room: RoomState) => Option.getOrThrow(clockOf(room).main).timer

const sideDeadline = (room: RoomState) => Option.getOrThrow(clockOf(room).side).deadline

const hashOfSeat = (seat: SeatId) => ({ seat, hash: hashOf(seat) })

/** The cards `seat` holds. */
const ownOf = (room: RoomState, seat: SeatId) =>
	room.kind === "playing"
		? Array.findFirst(room.game.seats, each => each.id === seat)
		: Option.none()

/** What a turn starts with at a table whose host left the timer alone. */
const turnTime = standardSettings.turnSeconds * rules.turnSecond

const actionOf = (room: RoomState) =>
	room.kind === "playing" ? room.action : Option.none<LastAction>()

const maritime = (room: RoomState) => {
	const turn = turnOf(room, "A")

	// The rigged hand always affords a bank trade.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	return Array.getUnsafe(turn.maritime, 0)
}

describe("clock rules", () => {
	it("are the operator's values, in one place, and scale together", () => {
		expect(rules).toMatchObject({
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
		})
		expect(rules.actionBonus.build).toBe(15_000)
		expect(rules.actionBonus["end-turn"]).toBe(0)

		// Only actions a seat chooses earn time; rolling and forced moves earn none.
		for (const kind of [
			"roll",
			"discard",
			"move-robber",
			"choose-victim",
			"free-road",
			"propose-trade",
			"respond-trade",
			"close-trade",
		] as const)
			expect(rules.actionBonus[kind]).toBe(0)

		for (const kind of [
			"build",
			"buy-development",
			"maritime",
			"play-knight",
			"confirm-trade",
		] as const)
			expect(rules.actionBonus[kind]).toBe(15_000)

		const short = scaledClockRules(0.1)
		expect(short).toMatchObject({
			roll: 1_000,
			turnSecond: 100,
			turnExtra: 3_000,
			pace: 75,
			discard: 1_500,
			cleanup: 360_000,
		})
		expect(short.actionBonus.build).toBe(1_500)
		expect(short.actionBonus["end-turn"]).toBe(0)

		for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
			expect(scaledClockRules(invalid)).toBe(rules)
	})
})

describe("no clocks", () => {
	// A won game is checked at the end of every clock-driven game in bot-game.test.ts.
	it("run in the lobby", () => {
		const lobby = lobbyOf(["A", "B", "C"])
		expect(clockOf(lobby)).toEqual(idleClock)
		expect(dueOf(clockOf(lobby))).toEqual(Option.none())
		expect(publicClocks({ room: lobby, now: 0 })).toEqual([])
	})
})

describe("the seat that goes first", () => {
	it.each([
		[["A", "B", "C"], 0, "A"],
		[["A", "B", "C"], 2, "C"],
		[["A", "B", "C", "D"], 3, "D"],
	] as const)("is drawn as the game starts: of %j, draw %i is seat %s", (seats, draw, first) =>
		run(
			Effect.gen(function* () {
				draws.push(draw)
				let room = yield* started(seats)
				expect(Option.map(mainOf(room), ({ seat }) => seat)).toEqual(Option.some(first))

				while (room.kind === "placing") {
					const { seat } = Option.getOrThrow(mainOf(room))
					const attempt = yield* choice(room, seat)
					room = yield* play(room, seat, attempt)
				}

				expect(turnOf(room, first).kind).toBe("awaiting-roll")
			}),
		),
	)
})

describe("placement clock", () => {
	it("gives each placement turn 180 s, then the bot places both pieces, thinking over the second", () =>
		run(
			Effect.gen(function* () {
				const room = yield* started(["A", "B", "C"])
				const first = yield* alarm(room)
				const second = yield* alarm(first.room)
				const after = yield* now

				return { room, first, second, after }
			}),
		).then(({ room, first, second, after }) => {
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: 180_000 })
			expect(publicClocks({ room: room, now: 0 })).toEqual([
				{
					decision: "placement",
					seats: ["A"],
					timer: { kind: "running", deadline: 180_000, left: 180_000 },
				},
			])

			// The settlement goes at the deadline itself; the bot then wakes a pace later.
			expect(first.moves).toEqual([
				{ seat: "A", kind: "place-settlement", cause: "bot", accepted: true },
			])
			expect(publicClocks({ room: first.room, now: 180_000 })).toEqual([
				{ decision: "placement", seats: ["A"], timer: { kind: "bot" } },
			])
			expect(clockOf(first.room).bot).toEqual(
				Option.some({
					key: { decision: "placement", seat: "A", mark: 0 },
					asked: [],
					next: Option.some(180_000 + rules.pace),
					considered: false,
					opened: Option.none(),
				}),
			)

			expect(second.moves).toEqual([
				{ seat: "A", kind: "place-road", cause: "bot", accepted: true },
			])
			expect(after).toBe(180_000 + rules.think)

			// Seat B's placement turn has its own full clock. Seat A did nothing for its whole placement
			// turn, so it is absent: its sockets are closed for inactivity.
			expect(clockOf(second.room).bot).toEqual(Option.none())
			expect(mainTimer(second.room)).toEqual({
				kind: "running",
				deadline: 180_000 + rules.think + 180_000,
			})
			expect(absentOf(first.room)).toEqual(["A"])
			expect(absentOf(second.room)).toEqual(["A"])
			expect(socketFate({ room: second.room, ...hashOfSeat("A") })).toBe("inactive")
		}))

	it("plays the last seat's second placement turn itself, with no clock, after its first ran out", () =>
		run(
			Effect.gen(function* () {
				let room = yield* started(["A", "B", "C"])

				// Seats A and B place at once; seat C, last in the snake, lets its clock run out.
				for (const seat of ["A", "A", "B", "B"] as const) {
					const attempt = yield* choice(room, seat)
					room = yield* play(room, seat, attempt)
				}

				const first = yield* alarm(room)
				const second = yield* alarm(first.room)
				const third = yield* alarm(second.room)

				return { moves: [...first.moves, ...second.moves], room: second.room, third }
			}),
		).then(({ moves, room, third }) => {
			expect(moves).toEqual([
				{ seat: "C", kind: "place-settlement", cause: "bot", accepted: true },
				{ seat: "C", kind: "place-road", cause: "bot", accepted: true },
			])
			expect(absentOf(room)).toEqual(["C"])
			expect(Option.getOrThrow(mainOf(room))).toEqual({ decision: "placement", seat: "C", mark: 3 })
			expect(clockOf(room).main).toEqual(Option.none())
			expect(dueOf(clockOf(room))).toEqual(
				Option.some({ at: 180_000 + rules.think + rules.pace, which: "bot" }),
			)
			expect(publicClocks({ room, now: 180_000 + rules.think })).toEqual([
				{ decision: "placement", seats: ["C"], timer: { kind: "bot" } },
			])
			expect(third.moves).toEqual([
				{ seat: "C", kind: "place-settlement", cause: "bot", accepted: true },
			])
		}))

	it("keeps a player who placed a settlement but was too slow with the road, and the bot places the road", () =>
		run(
			Effect.gen(function* () {
				const room = yield* started(["A", "B", "C"])
				const half = yield* Effect.flatMap(choice(room, "A"), attempt => play(room, "A", attempt))

				return yield* alarm(half)
			}),
		).then(({ room, moves }) => {
			expect(moves).toEqual([{ seat: "A", kind: "place-road", cause: "bot", accepted: true }])
			expect(absentOf(room)).toEqual([])
		}))
})

/** The cards all hands together gained between two rooms. */
const gained = (before: RoomState, after: RoomState) => {
	const held = (room: RoomState, resource: Resource) =>
		room.kind === "playing"
			? Array.reduce(room.game.seats, 0, (sum, seat) => sum + seat.hand[resource])
			: 0

	return Record.map(hand({}), (_, resource) => held(after, resource) - held(before, resource))
}

/** The last action without what it paid, where a test is about who made it. */
const unpaid = (room: RoomState) =>
	Option.map(actionOf(room), action => ({ ...action, exchange: Option.none() }))

describe("roll clock", () => {
	it("rolls for the seat after 10 s with the roll its own view projects", () =>
		run(
			Effect.gen(function* () {
				const room = yield* placed(["A", "B", "C"])

				return { room, expired: yield* alarm(room) }
			}),
		).then(({ room, expired }) => {
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: 10_000 })
			expect(expired.moves).toEqual([{ seat: "A", kind: "roll", cause: "main", accepted: true }])
			expect(actionOf(expired.room)).toEqual(
				Option.some({
					seat: "A",
					kind: "roll",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.some({ give: hand({}), receive: gained(room, expired.room) }),
				}),
			)

			// The turn after the roll starts its own 60 s; a roll clock does not mark the seat absent.
			expect(Option.getOrThrow(mainOf(expired.room)).decision).toBe("turn")
			expect(mainTimer(expired.room)).toEqual({ kind: "running", deadline: 70_000 })
			expect(absentOf(expired.room)).toEqual([])
		}))

	it("lets a seat's move just before the deadline win, and the stale alarm do nothing", () =>
		run(
			Effect.gen(function* () {
				const room = yield* placed(["A", "B", "C"])
				yield* at(9_999)
				const own = yield* rolled(room)

				// The alarm set for the old deadline still fires.
				yield* at(10_000)

				return { room: own, late: yield* catchUp(own) }
			}),
		).then(({ room, late }) => {
			expect(unpaid(room)).toEqual(
				Option.some({
					seat: "A",
					kind: "roll",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(late.moves).toEqual([])
			expect(late.room).toBe(room)
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: 9_999 + 60_000 })
		}))

	it("makes the expired decision first when a seat's move arrives after the deadline", () =>
		run(
			Effect.gen(function* () {
				const room = yield* placed(["A", "B", "C"])
				const turn = turnOf(room, "A")

				// Play starts with seat A before its roll.
				if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")

				// The alarm has not run yet when seat A's roll arrives.
				yield* at(10_001)

				return yield* handle({ room, seat: "A", message: submit(turn.roll) })
			}),
		).then(({ caught, outcome }) => {
			expect(caught.moves).toEqual([{ seat: "A", kind: "roll", cause: "main", accepted: true }])
			expect(Result.isFailure(outcome)).toBe(true)
			expect(unpaid(caught.room)).toEqual(
				Option.some({
					seat: "A",
					kind: "roll",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
		}))
})

describe("turn clock", () => {
	it("adds 15 s for each action by the active seat, up to 90 s remaining", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				const timers = [mainTimer(room)]

				yield* at(10_000)

				for (let action = 0; action < 3; action++) {
					room = yield* play(room, "A", maritime(room))
					timers.push(mainTimer(room))
				}

				const turn = turnOf(room, "A")

				// Seat A still holds ordinary actions.
				if (turn.kind !== "actions") throw new Error("Expected actions")
				room = yield* play(room, "A", turn.endTurn)
				timers.push(mainTimer(room))

				return timers
			}),
		).then(timers => {
			expect(timers).toEqual([
				{ kind: "running", deadline: 60_000 },
				// 50 s left plus 15 s.
				{ kind: "running", deadline: 10_000 + 65_000 },
				{ kind: "running", deadline: 10_000 + 80_000 },
				// Capped at 90 s remaining.
				{ kind: "running", deadline: 10_000 + 90_000 },
				// Ending the turn hands seat B its roll clock.
				{ kind: "running", deadline: 10_000 + 10_000 },
			])
		}))

	it("follows the timer the host chose, and never goes more than 30 seconds above it", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])

				return yield* Effect.forEach(
					[10, 240],
					turnSeconds =>
						Effect.gen(function* () {
							yield* at(0)
							const settings = { ...base.settings, turnSeconds }

							let room = yield* rolled(
								rig({ ...base, settings }, { A: hand({ brick: 12 }), B: hand({}), C: hand({}) }),
							)

							const timers = [mainTimer(room)]

							for (let action = 0; action < 3; action++) {
								room = yield* play(room, "A", maritime(room))
								timers.push(mainTimer(room))
							}

							return timers
						}),
					{ concurrency: 1 },
				)
			}),
		).then(tables => {
			expect(tables).toEqual(
				Array.map([10_000, 240_000], turn =>
					Array.map([0, 15_000, 30_000, 30_000], extra => ({
						kind: "running",
						deadline: turn + extra,
					})),
				),
			)
		}))

	it("adds nothing for an offer the active seat proposes and closes again", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))
				const timers = [mainTimer(room)]
				yield* at(10_000)

				for (let round = 0; round < 3; round++) {
					const turn = turnOf(room, "A")

					// Seat A holds ordinary actions between its offers.
					if (turn.kind !== "actions") throw new Error("Expected actions")

					room = yield* play(room, "A", {
						kind: "propose-trade",
						expected: Option.getOrThrow(turn.proposal),
						terms: { give: one("lumber"), receive: one("ore") },
					})
					const offering = turnOf(room, "A")

					// Seat A may withdraw its own offer.
					if (offering.kind !== "offering") throw new Error("Expected an open offer")
					room = yield* play(room, "A", offering.close)
					timers.push(mainTimer(room))
				}

				return timers
			}),
		).then(timers => {
			expect(timers).toEqual(Array.replicate({ kind: "running", deadline: 60_000 }, 4))
		}))

	it("adds nothing for another seat's move", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))
				const before = mainTimer(room)
				const turn = turnOf(room, "A")

				if (turn.kind !== "actions") throw new Error("Expected actions")
				yield* at(1_000)

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(turn.proposal),
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const responding = turnOf(room, "B")

				if (responding.kind !== "responding") throw new Error("Expected a response")
				yield* at(2_000)
				room = yield* play(room, "B", Option.getOrThrow(responding.accept))

				return [before, mainTimer(room)]
			}),
		).then(timers => {
			expect(timers).toEqual([
				{ kind: "running", deadline: 60_000 },
				{ kind: "running", deadline: 60_000 },
			])
		}))

	it("ends a turn that runs out, spending none of the seat's cards, and leaves its player at the table", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const dealt = deal(rig(base, { A: hand({ lumber: 16 }) }), "A", "road-building")
				const room = yield* rolled(dealt)
				const offered = turnOf(room, "A")
				const expired = yield* alarm(room)

				return { room, offered, expired, after: yield* now }
			}),
		).then(({ room, offered, expired, after }) => {
			// The seat could have traded with the bank and played its card.
			expect(offered.kind === "actions" ? offered.maritime.length : 0).toBeGreaterThan(0)
			expect(offered.kind === "actions" ? offered.plays.length : 0).toBeGreaterThan(0)

			expect(after).toBe(60_000)
			expect(expired.moves).toEqual([
				{ seat: "A", kind: "end-turn", cause: "main", accepted: true },
			])
			expect(actionOf(expired.room)).toEqual(
				Option.some({
					seat: "A",
					kind: "end-turn",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(ownOf(expired.room, "A")).toEqual(ownOf(room, "A"))

			// The next seat's roll gets its normal clock.
			expect(Option.getOrThrow(mainOf(expired.room))).toEqual({
				decision: "roll",
				seat: "B",
				mark: 0,
			})
			expect(mainTimer(expired.room)).toEqual({ kind: "running", deadline: 70_000 })
			expect(absentOf(expired.room)).toEqual([])
			expect(socketFate({ room: expired.room, ...hashOfSeat("A") })).toBe("view")
		}))
})

/** The room with `seats` absent, as a turn clock running out leaves it, rearmed at the current time. */
const away = (room: RoomState, seats: ReadonlyArray<SeatId>) =>
	arm(withAbsent({ room, absent: seats }))

/** A present seat plays its own legal moves until the main decision passes to another seat. */
const playThrough = Effect.fn(function* (start: RoomState, seat: SeatId) {
	let room = start

	while (Option.exists(mainOf(room), main => main.seat === seat)) {
		const attempt = yield* choice(room, seat)
		room = yield* play(room, seat, attempt)
	}

	return room
})

/** `seat`'s player does nothing while its clocks run out, until the main decision passes to another seat. */
const sitOut = Effect.fn(function* (start: RoomState, seat: SeatId) {
	let room = start

	while (Option.exists(mainOf(room), main => main.seat === seat)) room = (yield* alarm(room)).room

	return room
})

/** Seats B and C play their turns at once, so seat A's next roll arrives. */
const roundToA = (room: RoomState) =>
	playThrough(room, "B").pipe(Effect.flatMap(next => playThrough(next, "C")))

/** Runs every alarm while the bot owes moves for `seat`'s main decision; returns each move's time. */
const botThrough = Effect.fn(function* (start: RoomState, seat: SeatId) {
	let room = start
	const moves: Array<RoomMove> = []
	const times: Array<number> = []

	while (Option.exists(mainOf(room), main => main.seat === seat)) {
		const next = yield* alarm(room)
		room = next.room
		moves.push(...next.moves)
		const time = yield* now
		times.push(time)
	}

	return { room, moves, times }
})

type PacedInput = {
	readonly moves: ReadonlyArray<RoomMove>
	readonly times: ReadonlyArray<number>
}

/** Whether every move after the first took the pause of its kind. None of them is a trade. */
const paced = ({ moves, times }: PacedInput) =>
	moves.length === times.length &&
	Array.every(moves, ({ kind }, index) => {
		const pause = kind === "roll" || kind === "end-turn" ? rules.pace : rules.think

		return (
			index === 0 || Array.getUnsafe(times, index) - Array.getUnsafe(times, index - 1) === pause
		)
	})

describe("idle players", () => {
	it("become absent only when they do nothing for two of their turns in a row, which closes their sockets", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const first = yield* sitOut(base, "A")
				const second = yield* Effect.flatMap(roundToA(first), next => sitOut(next, "A"))
				const time = yield* now

				return { first, second, third: yield* roundToA(second), time }
			}),
		).then(({ first, second, third, time }) => {
			expect(idleTurns({ clock: clockOf(first), seat: "A" })).toBe(1)
			expect(absentOf(first)).toEqual([])
			expect(socketFate({ room: first, ...hashOfSeat("A") })).toBe("view")

			expect(absentOf(second)).toEqual(["A"])
			expect(socketFate({ room: second, ...hashOfSeat("A") })).toBe("inactive")
			expect(socketFate({ room: second, ...hashOfSeat("B") })).toBe("view")
			expect(socketFate({ room: second, seat: "B", hash: hashOf("C") })).toBe("removed")

			// From then on the bot plays seat A, with no clock.
			expect(publicClocks({ room: third, now: time })).toEqual([
				{ decision: "roll", seats: ["A"], timer: { kind: "bot" } },
			])
		}))

	it("stay for as long as they do one thing a round, however many of their turns run out", () =>
		run(
			Effect.gen(function* () {
				let room: RoomState = yield* placed(["A", "B", "C"])

				for (let round = 0; round < 3; round++) {
					// The roll and the turn both run out, with one exchange at the bank between them.
					room = rig((yield* alarm(room)).room, { A: hand({ lumber: 4 }) })
					room = yield* play(room, "A", maritime(room))
					room = yield* sitOut(room, "A")
					room = yield* roundToA(room)
				}

				// Two whole turns of nothing after the last exchange.
				const once = yield* sitOut(room, "A")
				const twice = yield* Effect.flatMap(roundToA(once), next => sitOut(next, "A"))

				return { room, once, twice }
			}),
		).then(({ room, once, twice }) => {
			expect(absentOf(room)).toEqual([])
			expect(absentOf(once)).toEqual([])
			expect(absentOf(twice)).toEqual(["A"])
		}))

	it("show they are there with a move on another seat's turn, or one that came too late", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const ore = { A: hand({ ore: 2 }), B: hand({ ore: 2 }), C: hand({ ore: 2 }) }
				const satOut = yield* sitOut(base, "A")
				const once = rig(satOut, ore)
				const turn = turnOf(once, "B")

				// Seat B is about to roll after seat A sat its turn out.
				if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
				const acting = yield* play(once, "B", turn.roll)
				const bActions = turnOf(acting, "B")

				if (bActions.kind !== "actions") throw new Error("Expected actions")

				const proposed = yield* play(acting, "B", {
					kind: "propose-trade",
					expected: Option.getOrThrow(bActions.proposal),
					terms: { give: one("ore"), receive: one("lumber") },
				})

				const asking = turnOf(proposed, "A")

				if (asking.kind !== "responding") throw new Error("Expected a response")
				const offered = yield* play(proposed, "A", asking.decline)

				const second = yield* roundToA(once)
				const rolledFor = (yield* alarm(second)).room
				const end = turnOf(rolledFor, "A")

				// The room rolled for seat A, whose second idle turn is now running out.
				if (end.kind !== "actions") throw new Error("Expected actions")
				yield* at(Option.getOrThrow(dueOf(clockOf(rolledFor))).at + 100)

				const late = yield* handle({ room: rolledFor, seat: "A", message: submit(end.endTurn) })

				return { once, offered, late }
			}),
		).then(({ once, offered, late }) => {
			expect(idleTurns({ clock: clockOf(once), seat: "A" })).toBe(1)
			expect(idleTurns({ clock: clockOf(offered), seat: "A" })).toBe(0)

			// The room had already ended the turn, but its player was there.
			expect(late.caught.moves).toMatchObject([{ seat: "A", kind: "end-turn", cause: "main" }])
			expect(Result.isFailure(late.outcome)).toBe(true)
			expect(absentOf(late.caught.room)).toEqual([])
		}))

	it("are counted in storage, and a room stored before counting starts with nobody idle", () =>
		run(
			Effect.gen(function* () {
				const room = yield* Effect.flatMap(placed(["A", "B", "C"]), base => sitOut(base, "A"))
				const raw = yield* writeStored(room)

				return {
					room,
					read: yield* readStored(Option.some(raw)),
					older: yield* readStored(Option.some(Str.replace(/,"idle":\[.*?\]/, "")(raw))),
				}
			}),
		).then(({ room, read, older }) => {
			expect(clockOf(room).idle).toEqual([
				{ seat: "A", turns: 1 },
				{ seat: "B", turns: 1 },
			])
			expect(read).toEqual({ kind: "ready", room })
			expect(older).toEqual({
				kind: "ready",
				room: withClock({ room, clock: { ...clockOf(room), idle: [] } }),
			})
		}))
})

describe("absent seats", () => {
	it("plays an absent seat's next roll and whole turn at pace, without waiting for its clocks", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = yield* away(room, ["A"])
				room = (yield* botThrough(room, "A")).room

				// Seats B and C play their own turns at once; seat A's roll then arrives.
				room = yield* playThrough(room, "B")
				room = yield* playThrough(room, "C")
				const arrived = yield* now
				const waiting = room
				const next = yield* botThrough(room, "A")

				return { arrived, waiting, next }
			}),
		).then(({ arrived, waiting, next }) => {
			expect(absentOf(waiting)).toEqual(["A"])
			expect(Option.getOrThrow(mainOf(waiting))).toEqual({ decision: "roll", seat: "A", mark: 0 })
			expect(clockOf(waiting).main).toEqual(Option.none())
			expect(dueOf(clockOf(waiting))).toEqual(
				Option.some({ at: arrived + rules.pace, which: "bot" }),
			)

			// The roll goes one pace after it arrived, then the turn, each move after its own pause.
			expect(Array.getUnsafe(next.times, 0)).toBe(arrived + rules.pace)
			expect(paced(next)).toBe(true)
			expect(Array.getUnsafe(next.moves, 0)).toEqual({
				seat: "A",
				kind: "roll",
				cause: "bot",
				accepted: true,
			})
			expect(Array.last(next.moves).pipe(Option.map(move => move.kind))).toEqual(
				Option.some("end-turn"),
			)
			expect(Array.every(next.moves, move => move.seat === "A" && move.cause === "bot")).toBe(true)

			// Seat B's roll keeps its normal clock.
			expect(mainTimer(next.room)).toEqual({
				kind: "running",
				deadline: Option.getOrThrow(Array.last(next.times)) + rules.roll,
			})
		}))

	it("discards for an absent seat a while into a seven's window, while a present seat keeps the window's clock", () =>
		run(
			Effect.gen(function* () {
				const placedRoom = yield* placed(["A", "B", "C", "D"])

				const rigged = rig(placedRoom, {
					A: hand({ ore: 1 }),
					B: hand({ lumber: 9 }),
					C: hand({ grain: 9 }),
					D: hand({ wool: 1 }),
				})

				let room = yield* away(rigged, ["C"])
				scriptSeven()
				room = yield* rolled(room)
				const opened = room
				const stood = yield* alarm(room)
				room = stood.room
				const afterStandIn = room
				yield* at(1_000)
				const own = yield* choice(room, "B")
				room = yield* play(room, "B", own)

				return { opened, stood, afterStandIn, room }
			}),
		).then(({ opened, stood, afterStandIn, room }) => {
			expect(publicClocks({ room: opened, now: 0 })).toEqual([
				{
					decision: "discard",
					seats: ["B", "C"],
					timer: { kind: "running", deadline: 15_000, left: 15_000 },
				},
				{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 60_000 } },
			])
			expect(dueOf(clockOf(opened))).toEqual(Option.some({ at: rules.think, which: "stand" }))

			expect(stood.moves).toEqual([{ seat: "C", kind: "discard", cause: "stand", accepted: true }])

			// Seat B still owes, against the window's own deadline; no stand-in is due.
			expect(sideDeadline(afterStandIn)).toBe(15_000)
			expect(clockOf(afterStandIn).standIn).toEqual(Option.none())
			expect(publicClocks({ room: afterStandIn, now: rules.think })[0]?.seats).toEqual(["B"])

			// Seat B's discard ends the window; present seat A moves the robber on its own clock.
			expect(Option.getOrThrow(sideOf(room)).key.decision).toBe("robber")
			expect(sideDeadline(room)).toBe(1_000 + rules.robber)
			expect(absentOf(room)).toEqual(["C"])
		}))

	it("runs no window clock when only absent seats owe a discard, discarding for each in turn; a rejoin between them stops the bot", () =>
		run(
			Effect.gen(function* () {
				const placedRoom = yield* placed(["A", "B", "C", "D"])

				const rigged = rig(placedRoom, {
					A: hand({ ore: 1 }),
					B: hand({ lumber: 9 }),
					C: hand({ grain: 9 }),
					D: hand({ wool: 1 }),
				})

				let room = yield* away(rigged, ["B", "C"])
				scriptSeven()
				room = yield* rolled(room)
				const opened = room
				const first = yield* alarm(room)
				room = first.room
				const between = room

				// Seat C joins again before the bot's next move.
				yield* at(rules.think + 200)
				const back = yield* admit({ room: room, seat: "C", join: true })

				return { opened, first, between, back }
			}),
		).then(({ opened, first, between, back }) => {
			expect(clockOf(opened).side).toEqual(Option.none())
			expect(publicClocks({ room: opened, now: 0 })).toEqual([
				{ decision: "discard", seats: ["B", "C"], timer: { kind: "bot" } },
				{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 60_000 } },
			])
			expect(first.moves).toEqual([{ seat: "B", kind: "discard", cause: "stand", accepted: true }])
			expect(clockOf(between).standIn).toEqual(Option.some(2 * rules.think))

			// Seat C is back: no stand-in is due, and its discard runs a fresh window clock.
			expect(back.moves).toEqual([])
			expect(absentOf(back.room)).toEqual(["B"])
			expect(clockOf(back.room).standIn).toEqual(Option.none())
			expect(sideDeadline(back.room)).toBe(rules.think + 200 + rules.discard)
			expect(socketFate({ room: back.room, ...hashOfSeat("C") })).toBe("view")
		}))

	it("declines an offer for an absent seat a while after it arrives, while the trade clock runs for present seats", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* away(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }), ["B"])
				room = yield* rolled(room)
				const turn = turnOf(room, "A")

				// Seat A holds ordinary actions after its roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(turn.proposal),
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const offered = room
				const declined = yield* alarm(room)

				return { offered, declined }
			}),
		).then(({ offered, declined }) => {
			expect(sideDeadline(offered)).toBe(rules.trade)
			expect(publicClocks({ room: offered, now: 0 })).toEqual([
				{
					decision: "trade",
					seats: ["B", "C", "A"],
					timer: { kind: "running", deadline: 15_000, left: 15_000 },
				},
				{
					decision: "turn",
					seats: ["A"],
					timer: { kind: "running", deadline: 60_000, left: 60_000 },
				},
			])
			expect(dueOf(clockOf(offered))).toEqual(Option.some({ at: rules.pace, which: "stand" }))
			expect(declined.moves).toEqual([
				{ seat: "B", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(actionOf(declined.room)).toEqual(
				Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(Option.map(sideOf(declined.room), ({ seats }) => seats)).toEqual(
				Option.some(["C", "A"]),
			)
			expect(mainTimer(declined.room)).toEqual({ kind: "running", deadline: 60_000 })
		}))

	it("declines a second offer for an absent seat a while after that offer arrives, not after the first", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* away(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }), ["B"])
				room = yield* rolled(room)

				const offer = (current: RoomState) => {
					const turn = turnOf(current, "A")

					// Seat A holds ordinary actions after its roll.
					if (turn.kind !== "actions") throw new Error("Expected actions")

					return play(current, "A", {
						kind: "propose-trade",
						expected: Option.getOrThrow(turn.proposal),
						terms: { give: one("lumber"), receive: one("ore") },
					})
				}

				room = yield* offer(room)
				const first = room

				// Seat A withdraws its offer before the bot answers, then offers again.
				yield* at(rules.pace - 100)
				const close = turnOf(room, "A")

				if (close.kind !== "offering") throw new Error("Expected an open offer")
				room = yield* play(room, "A", close.close)
				const withdrawn = room
				yield* at(rules.pace - 50)
				room = yield* offer(room)
				const second = room
				const declined = yield* alarm(room)
				const after = yield* now

				return { first, withdrawn, second, declined, after }
			}),
		).then(({ first, withdrawn, second, declined, after }) => {
			expect(clockOf(first).standIn).toEqual(Option.some(rules.pace))
			expect(clockOf(withdrawn).standIn).toEqual(Option.none())

			// The second offer waits the whole pause from its own arrival.
			expect(clockOf(second).standIn).toEqual(Option.some(rules.pace - 50 + rules.pace))
			expect(after).toBe(rules.pace - 50 + rules.pace)
			expect(declined.moves).toEqual([
				{ seat: "B", kind: "respond-trade", cause: "stand", accepted: true },
			])
		}))

	it("lets a rejoining seat take its turn back between two bot moves with a fresh turn clock", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = yield* away(room, ["A"])
				const playing = room
				yield* at(200)
				const back = yield* admit({ room: room, seat: "A", join: true })
				room = back.room
				const moved = maritime(room)
				const own = yield* play(room, "A", moved)
				const unchanged = yield* admit({ room: own, seat: "B", join: true })

				return { playing, back, own, unchanged, moved }
			}),
		).then(({ playing, back, own, unchanged, moved }) => {
			expect(clockOf(playing).bot).toEqual(
				Option.some({
					key: { decision: "turn", seat: "A", mark: 0 },
					next: Option.some(rules.pace),
					considered: false,
					opened: Option.none(),
					asked: [],
				}),
			)

			// No bot move was due yet; the bot stops, and the turn runs a fresh 60 s from the rejoin.
			expect(back.moves).toEqual([])
			expect(absentOf(back.room)).toEqual([])
			expect(clockOf(back.room).bot).toEqual(Option.none())
			expect(mainTimer(back.room)).toEqual({ kind: "running", deadline: 200 + turnTime })
			expect(dueOf(clockOf(back.room))).toEqual(Option.some({ at: 200 + turnTime, which: "main" }))
			expect(socketFate({ room: back.room, ...hashOfSeat("A") })).toBe("view")

			// The player's own move is accepted and earns time as usual.
			expect(actionOf(own)).toEqual(
				Option.some({
					seat: "A",
					kind: "maritime",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.some(moved.terms),
				}),
			)
			expect(mainTimer(own)).toEqual({ kind: "running", deadline: 200 + turnTime + 15_000 })

			// A seat that was not absent joins again without changing the room.
			expect(unchanged.room).toBe(own)
		}))

	it("makes a move already due before a rejoin, then hands the seat back", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = yield* away(room, ["A"])
				yield* at(rules.think + 100)

				return yield* admit({ room: room, seat: "A", join: true })
			}),
		).then(back => {
			expect(back.moves).toMatchObject([{ seat: "A", cause: "bot", accepted: true }])
			expect(absentOf(back.room)).toEqual([])
			expect(clockOf(back.room).bot).toEqual(Option.none())
		}))

	it("takes an absent seat back only for a socket marked as the player's join; a reconnecting socket is closed for inactivity", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = yield* away(room, ["A"])
				yield* at(200)
				const reconnected = yield* admit({ room, seat: "A", join: false })
				const joined = yield* admit({ room, seat: "A", join: true })
				const present = yield* admit({ room, seat: "B", join: false })
				const presentJoin = yield* admit({ room, seat: "B", join: true })

				return { room, reconnected, joined, present, presentJoin }
			}),
		).then(({ room, reconnected, joined, present, presentJoin }) => {
			// Without the marker the room is unchanged: seat A stays absent and its socket is closed.
			expect(reconnected.room).toBe(room)
			expect(reconnected.moves).toEqual([])
			expect(absentOf(reconnected.room)).toEqual(["A"])
			expect(socketFate({ room: reconnected.room, ...hashOfSeat("A") })).toBe("inactive")

			// With it, seat A takes its turn back and its socket gets a view.
			expect(absentOf(joined.room)).toEqual([])
			expect(clockOf(joined.room).bot).toEqual(Option.none())
			expect(mainTimer(joined.room)).toEqual({ kind: "running", deadline: 200 + turnTime })
			expect(socketFate({ room: joined.room, ...hashOfSeat("A") })).toBe("view")

			// A present seat connects as before, marked or not.
			expect(present.room).toBe(room)
			expect(socketFate({ room: present.room, ...hashOfSeat("B") })).toBe("view")
			expect(absentOf(presentJoin.room)).toEqual(["A"])
			expect(socketFate({ room: presentJoin.room, ...hashOfSeat("B") })).toBe("view")
		}))

	it("closes a socket reconnecting on its own after its turn clock ran out but before the alarm", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const second = yield* Effect.flatMap(sitOut(base, "A"), roundToA)

				// The room has rolled for seat A, and its second idle turn has just run out.
				const room = (yield* alarm(second)).room
				yield* at(Option.getOrThrow(dueOf(clockOf(room))).at + 200)

				return yield* admit({ room, seat: "A", join: false })
			}),
		).then(reconnected => {
			expect(absentOf(reconnected.room)).toEqual(["A"])
			expect(socketFate({ room: reconnected.room, ...hashOfSeat("A") })).toBe("inactive")
		}))

	it("marks a seat absent when its placement clock runs out and plays its next placement itself", () =>
		run(
			Effect.gen(function* () {
				let room = yield* started(["A", "B", "C"])
				const first = yield* alarm(room)
				room = (yield* alarm(first.room)).room

				// Seats B and C place both their turns at once; seat A's second placement then arrives.
				room = yield* playThrough(room, "B")
				room = yield* playThrough(room, "C")
				room = yield* playThrough(room, "B")
				const arrived = yield* now
				const waiting = room
				const next = yield* botThrough(room, "A")

				return { first, arrived, waiting, next }
			}),
		).then(({ first, arrived, waiting, next }) => {
			expect(absentOf(first.room)).toEqual(["A"])
			expect(Option.getOrThrow(mainOf(waiting))).toEqual({
				decision: "placement",
				seat: "A",
				mark: 5,
			})
			expect(clockOf(waiting).main).toEqual(Option.none())
			expect(Array.getUnsafe(next.times, 0)).toBe(arrived + rules.think)
			expect(paced(next)).toBe(true)
			expect(next.moves.slice(0, 2)).toEqual([
				{ seat: "A", kind: "place-settlement", cause: "bot", accepted: true },
				{ seat: "A", kind: "place-road", cause: "bot", accepted: true },
			])

			// The game starts with seat A, still absent, and the bot rolls for it without a clock.
			expect(next.room.kind).toBe("playing")
			expect(absentOf(next.room)).toEqual(["A"])
		}))
})

/** A started room of `players`, with bots the host added in the next `count` seats. */
const startedWith = (players: ReadonlyArray<SeatId>, count: number) =>
	human(
		Array.reduce(
			Array.makeBy(count, () => "bot"),
			lobbyOf(players),
			room =>
				Result.getOrThrow(step({ room, seat: "A", message: { kind: "add-bot", id: nextId++ } })),
		),
		"A",
		{ kind: "start", id: nextId++, settings: standardSettings },
	)

/** `seat`'s own move, chosen as the bot would choose it. */
const acts = Effect.fn(function* (room: RoomState, seat: SeatId) {
	const attempt = yield* choice(room, seat)

	return yield* play(room, seat, attempt)
})

/** Placement finished: players move at once, and each bot's pieces come from the room's alarms. */
const placedWith = Effect.fn(function* (players: ReadonlyArray<SeatId>, count: number) {
	let room = yield* startedWith(players, count)

	while (room.kind === "placing") {
		const seat = Option.getOrThrow(mainOf(room)).seat

		if (players.includes(seat)) room = yield* acts(room, seat)
		else room = (yield* alarm(room)).room
	}

	return room
})

describe("bot seats", () => {
	it("place with no clock, then the player's own clock runs", () =>
		run(
			Effect.gen(function* () {
				let room = yield* startedWith(["A"], 2)
				const first = room
				room = yield* acts(room, "A")
				room = yield* acts(room, "A")
				const handed = room
				const b = yield* botThrough(room, "B")
				const c = yield* botThrough(b.room, "C")
				const again = yield* botThrough(c.room, "B")

				return { first, handed, b, c, again }
			}),
		).then(({ first, handed, b, c, again }) => {
			expect(botsOf(first)).toEqual(["B", "C"])
			expect(mainTimer(first)).toEqual({ kind: "running", deadline: 180_000 })

			expect(clockOf(handed).main).toEqual(Option.none())
			expect(dueOf(clockOf(handed))).toEqual(Option.some({ at: rules.pace, which: "bot" }))
			expect(publicClocks({ room: handed, now: 0 })).toEqual([
				{ decision: "placement", seats: ["B"], timer: { kind: "bot" } },
			])

			// Seats B, C, C and B place two pieces each, thinking over every one.
			expect([...b.times, ...c.times, ...again.times]).toEqual(
				Array.makeBy(8, index => (index + 1) * rules.think),
			)
			expect([...b.moves, ...c.moves, ...again.moves]).toEqual(
				Array.flatMap(["B", "C", "C", "B"] as const, seat => [
					{ seat, kind: "place-settlement", cause: "bot", accepted: true },
					{ seat, kind: "place-road", cause: "bot", accepted: true },
				]),
			)

			// No bot is ever away, and no socket can hold its seat.
			expect(absentOf(again.room)).toEqual([])
			expect(socketFate({ room: again.room, ...hashOfSeat("B") })).toBe("removed")
			expect(Option.getOrThrow(mainOf(again.room)).seat).toBe("A")
			expect(mainTimer(again.room)).toEqual({
				kind: "running",
				deadline: 8 * rules.think + 180_000,
			})
		}))

	it("roll and play their whole turn at pace as their own moves, and the next player's roll is clocked", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)
				const passed = yield* playThrough(base, "A")
				// Seat B can build, and nobody has a card to trade, so no offer waits for an answer.
				let room = rig(passed, { A: zero, B: hand({ lumber: 1, brick: 1 }), C: zero })
				const arrived = yield* now
				const waiting = room
				const actions = []
				const moves = []
				const times = []

				while (Option.getOrThrow(mainOf(room)).seat !== "A") {
					const next = yield* alarm(room)
					room = next.room
					moves.push(...next.moves)
					actions.push(Option.getOrThrow(actionOf(room)))
					const time = yield* now
					times.push(time)
				}

				return { arrived, waiting, actions, moves, times, room }
			}),
		).then(({ arrived, waiting, actions, moves, times, room }) => {
			expect(Option.getOrThrow(mainOf(waiting))).toMatchObject({ decision: "roll", seat: "B" })
			expect(clockOf(waiting).main).toEqual(Option.none())
			expect(publicClocks({ room: waiting, now: arrived })).toEqual([
				{ decision: "roll", seats: ["B"], timer: { kind: "bot" } },
			])
			expect(Array.getUnsafe(times, 0)).toBe(arrived + rules.pace)
			expect(paced({ moves, times })).toBe(true)

			for (const seat of ["B", "C"] as const)
				expect(
					Array.map(
						Array.filter(moves, move => move.seat === seat && /^(roll|end-turn)$/.test(move.kind)),
						move => move.kind,
					),
				).toEqual(["roll", "end-turn"])

			expect(Array.every(moves, move => move.cause === "bot" && move.accepted)).toBe(true)

			// The room does not act for a bot: its moves carry no `auto` mark.
			expect(
				Array.map(actions, action =>
					action.kind === "roll" ? { ...action, exchange: Option.none() } : action,
				),
			).toEqual(
				Array.map(moves, ({ seat, kind }) => ({
					seat,
					kind,
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				})),
			)
			expect(absentOf(room)).toEqual([])
			expect(mainTimer(room)).toEqual({
				kind: "running",
				deadline: Option.getOrThrow(Array.last(times)) + rules.roll,
			})
		}))

	it("move the robber and steal within their own turn, with no robber clock", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)
				let room = yield* playThrough(rig(base, { A: hand({ ore: 1 }) }), "A")
				scriptSeven()
				const seven = yield* alarm(room)
				room = seven.room
				const opened = room
				const at = yield* now
				const played = yield* botThrough(room, "B")

				return { seven, opened, at, played }
			}),
		).then(({ seven, opened, at, played }) => {
			expect(seven.moves).toEqual([{ seat: "B", kind: "roll", cause: "bot", accepted: true }])
			expect(Option.getOrThrow(sideOf(opened)).key.decision).toBe("robber")
			expect(clockOf(opened).side).toEqual(Option.none())
			expect(dueOf(clockOf(opened))).toEqual(Option.some({ at: at + rules.pace, which: "bot" }))
			expect(played.moves[0]).toEqual({
				seat: "B",
				kind: "move-robber",
				cause: "bot",
				accepted: true,
			})
			expect(paced(played)).toBe(true)
		}))

	it("discard a while into a seven's window that a present player keeps the clock of", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 3)

				const rigged = rig(base, {
					A: hand({ lumber: 9 }),
					B: hand({ grain: 9 }),
					C: hand({ wool: 9 }),
					D: hand({ ore: 1 }),
				})

				const from = yield* now
				scriptSeven()
				const opened = yield* rolled(rigged)
				const first = yield* alarm(opened)
				const second = yield* alarm(first.room)
				const own = yield* acts(second.room, "A")

				return { from, opened, first, second, own }
			}),
		).then(({ from, opened, first, second, own }) => {
			expect(publicClocks({ room: opened, now: from })).toEqual([
				{
					decision: "discard",
					seats: ["A", "B", "C"],
					timer: { kind: "running", deadline: from + 15_000, left: 15_000 },
				},
				{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 60_000 } },
			])
			expect(first.moves).toEqual([{ seat: "B", kind: "discard", cause: "stand", accepted: true }])
			expect(second.moves).toEqual([{ seat: "C", kind: "discard", cause: "stand", accepted: true }])
			expect(actionOf(second.room)).toEqual(
				Option.some({
					seat: "C",
					kind: "discard",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.some({ give: hand({ wool: 4 }), receive: hand({}) }),
				}),
			)

			// The player still owes, against the window's own deadline, and nothing else is due.
			expect(sideDeadline(second.room)).toBe(from + 15_000)
			expect(clockOf(second.room).standIn).toEqual(Option.none())
			expect(Option.getOrThrow(sideOf(own)).key.decision).toBe("robber")
			expect(absentOf(own)).toEqual([])
		}))

	it("decline an offer that does not help them one at a time, as their own moves, auto-closing once every seat declines", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)

				let room = yield* rolled(
					rig(base, { A: hand({ lumber: 4 }), B: hand({ lumber: 2, ore: 1 }), C: zero }),
				)

				const turn = turnOf(room, "A")

				if (turn.kind !== "actions") throw new Error("Expected actions")

				const from = yield* now

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(turn.proposal),
					// One ore of a city's three is worth more to seat B than a third lumber.
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const offered = room
				const first = yield* alarm(room)
				const second = yield* alarm(first.room)

				return { from, offered, first, second }
			}),
		).then(({ from, offered, first, second }) => {
			expect(sideDeadline(offered)).toBe(from + rules.trade)
			expect(dueOf(clockOf(offered))).toEqual(
				Option.some({ at: from + rules.pace, which: "stand" }),
			)
			expect(first.moves).toEqual([
				{ seat: "B", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(actionOf(first.room)).toEqual(
				Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(second.moves).toEqual([
				{ seat: "C", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(actionOf(second.room)).toEqual(
				Option.some({
					seat: "C",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(sideOf(second.room)).toEqual(Option.none())
		}))

	it("are never absent beside a player who is, whose moves stay marked as the room's", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)

				// Seat A's player went idle: the bot plays its seat too.
				const idle = yield* Effect.flatMap(rolled(base), room => away(room, ["A"]))
				const own = yield* botThrough(idle, "A")
				const bots = yield* botThrough(own.room, "B")
				const back = yield* admit({ room: bots.room, seat: "A", join: true })
				const none = yield* admit({ room: back.room, seat: "B", join: true })

				return { own, bots, back, none }
			}),
		).then(({ own, bots, back, none }) => {
			for (const { room } of [own, bots]) expect(absentOf(room)).toEqual(["A"])
			expect(actionOf(own.room)).toEqual(
				Option.some({
					seat: "A",
					kind: "end-turn",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(actionOf(bots.room)).toEqual(
				Option.some({
					seat: "B",
					kind: "end-turn",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(absentOf(back.room)).toEqual([])

			// Joining changes nothing for a bot's seat: the bot keeps it.
			expect(none.room).toBe(back.room)
			expect(botsOf(none.room)).toEqual(["B", "C"])
		}))
})

describe("bot seats that trade", () => {
	const nearCity = hand({ wool: 3, grain: 1, ore: 3 })

	/** Seat B's bot after its roll with the hands given, about to make its next move. */
	const botTurn = (hands: Partial<Record<SeatId, typeof zero>>, count: number = 2) =>
		Effect.gen(function* () {
			let room = yield* Effect.flatMap(placedWith(["A"], count), base => playThrough(base, "A"))
			room = (yield* alarm(room)).room

			return rig(room, hands)
		})

	/** Seat B is a grain short of a city with wool to spare; seat A holds grain and seat C holds nothing. */
	const asks = botTurn({ A: hand({ grain: 2 }), B: nearCity, C: zero })

	const asking = Effect.flatMap(asks, alarm)

	const terms = { give: hand({ wool: 2 }), receive: one("grain") }

	const offerOf = (room: RoomState) =>
		room.kind === "playing" &&
		room.game.progress.kind === "running" &&
		room.game.progress.activity.kind === "ready"
			? room.game.progress.activity.offer
			: Option.none()

	const askedOf = (room: RoomState) =>
		Option.match(clockOf(room).bot, { onNone: () => [], onSome: ({ asked }) => asked })

	/** Seat A's answer to the offer open to it. */
	const answer = (room: RoomState, kind: "accept" | "decline") => {
		const turn = turnOf(room, "A")

		// The offer is seat A's to answer.
		if (turn.kind !== "responding") throw new Error("Expected an offer")

		return play(room, "A", kind === "decline" ? turn.decline : Option.getOrThrow(turn.accept))
	}

	const handOf = (room: RoomState, seat: SeatId) => {
		const view = viewFor({ room, viewer: seat })

		// Every caller is in play.
		if (view.kind !== "playing") throw new Error("Expected a playing view")

		return view.view.own.hand
	}

	/** Seat A's open offer on its own turn. */
	const proposes = (room: RoomState, offered: typeof terms) => {
		const turn = turnOf(room, "A")

		if (turn.kind !== "actions") throw new Error("Expected actions")

		return play(room, "A", {
			kind: "propose-trade",
			expected: Option.getOrThrow(turn.proposal),
			terms: offered,
		})
	}

	/** Every offer seat B's bot makes from `start` to the end of its turn, and the room then. */
	const offersThrough = Effect.fn(function* (start: RoomState) {
		const { room, moves } = yield* botThrough(start, "B")

		return {
			room,
			offers: Array.filter(moves, ({ kind }) => kind === "propose-trade").length,
			rejected: Array.filter(moves, ({ accepted }) => !accepted),
			last: Array.last(moves),
		}
	})

	it("propose an open trade on the trade clock, confirm the player's acceptance once the offer has stood for a while, and play on", () =>
		run(
			Effect.gen(function* () {
				const before = yield* asks
				const offered = yield* alarm(before)
				const time = yield* now
				// Bot C declines via stand-in.
				const cDeclined = yield* alarm(offered.room)
				yield* at(time + 3_000)
				const accepted = yield* answer(cDeclined.room, "accept")
				const confirmed = yield* alarm(accepted)
				const confirmedAt = yield* now
				const next = yield* alarm(confirmed.room)

				return {
					before,
					offered,
					cDeclined,
					time,
					accepted,
					confirmed,
					confirmedAt,
					next,
					after: yield* now,
				}
			}),
		).then(({ before, offered, cDeclined, time, confirmed, confirmedAt, next, after }) => {
			expect(offered.moves).toEqual([
				{ seat: "B", kind: "propose-trade", cause: "bot", accepted: true },
			])
			expect(
				Option.map(offerOf(offered.room), ({ from, terms: t }) => ({ from, terms: t })),
			).toEqual(Option.some({ from: "B", terms }))
			expect(actionOf(offered.room)).toEqual(
				Option.some({
					seat: "B",
					kind: "propose-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(sideDeadline(offered.room)).toBe(time + rules.trade)
			expect(askedOf(before)).toEqual([])
			expect(askedOf(offered.room)).toEqual(["B"])

			// Bot C declined via stand-in; trade clock deadline stays unchanged.
			expect(cDeclined.moves).toEqual([
				{ seat: "C", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(sideDeadline(cDeclined.room)).toBe(time + rules.trade)

			// Seat B confirms seat A's acceptance once it has thought, transferring the cards.
			expect(confirmedAt).toBe(time + rules.hearing + rules.pace)
			expect(confirmed.moves).toEqual([
				{ seat: "B", kind: "confirm-trade", cause: "bot", accepted: true },
			])
			expect(handOf(confirmed.room, "A")).toEqual(hand({ grain: 1, wool: 2 }))
			expect(handOf(confirmed.room, "B")).toEqual(hand({ wool: 1, grain: 2, ore: 3 }))
			expect(askedOf(confirmed.room)).toEqual(["B"])

			// The grain was the last card of its city.
			expect(after).toBe(time + rules.hearing + rules.pace + rules.think)
			expect(next.moves).toEqual([{ seat: "B", kind: "build", cause: "bot", accepted: true }])
		}))

	/** Bot B's offer once bot C has accepted it, while player A still owes an answer. */
	const acceptedByBot = Effect.gen(function* () {
		const ready = yield* botTurn({ A: hand({ grain: 2 }), B: nearCity, C: hand({ grain: 3 }) })
		const offered = yield* alarm(ready)
		const opened = yield* now
		const answered = yield* alarm(offered.room)

		return { opened, room: answered.room }
	})

	it("confirm another bot's acceptance only after the player has had time to answer", () =>
		run(
			Effect.gen(function* () {
				const { opened, room } = yield* acceptedByBot
				const answeredAt = yield* now
				const confirmed = yield* alarm(room)

				return { opened, room, answeredAt, confirmed, after: yield* now }
			}),
		).then(({ opened, room, answeredAt, confirmed, after }) => {
			expect(answeredAt).toBe(opened + rules.pace)
			expect(
				Option.map(offerOf(room), ({ responses }) =>
					Array.map(responses, ({ seat, response }) => `${seat} ${response.kind}`),
				),
			).toEqual(Option.some(["A pending", "C accepted"]))
			expect(after).toBe(opened + rules.hearing + rules.pace)
			expect(confirmed.moves).toEqual([
				{ seat: "B", kind: "confirm-trade", cause: "bot", accepted: true },
			])
		}))

	it("wait as long when the player has already answered, and hardly at all once the time is over", () =>
		run(
			Effect.gen(function* () {
				const { opened, room } = yield* acceptedByBot
				yield* at(opened + 3_000)
				const early = yield* Effect.flatMap(answer(room, "decline"), alarm)
				const earlyAt = (yield* now) - opened

				// Seat A alone may still answer, and does so late.
				const offered = yield* Effect.flatMap(asks, alarm)
				const time = yield* now
				const declined = yield* alarm(offered.room)
				yield* at(time + 9_000)
				const late = yield* Effect.flatMap(answer(declined.room, "accept"), alarm)

				return { early, earlyAt, late, lateAt: (yield* now) - time }
			}),
		).then(({ early, earlyAt, late, lateAt }) => {
			expect(early.moves).toMatchObject([{ seat: "B", kind: "confirm-trade", accepted: true }])
			expect(earlyAt).toBe(rules.hearing + rules.pace)
			expect(late.moves).toMatchObject([{ seat: "B", kind: "confirm-trade", accepted: true }])
			expect(lateAt).toBe(9_000 + rules.pace)
		}))

	it("leave a pause out of the time their offer has stood", () =>
		run(
			Effect.gen(function* () {
				const { opened, room } = yield* acceptedByBot
				const empty = pause({ room, now: opened + 2_000 })
				yield* at(opened + 60_000)
				const back = yield* admit({ room: empty, seat: "A", join: false })
				const confirmed = yield* Effect.flatMap(answer(back.room, "decline"), alarm)

				return { opened, confirmed, after: yield* now }
			}),
		).then(({ opened, confirmed, after }) => {
			expect(confirmed.moves).toMatchObject([{ seat: "B", kind: "confirm-trade", accepted: true }])
			expect(after).toBe(opened + 58_000 + rules.hearing + rules.pace)
		}))

	it("play on in a room stored before they waited longer over some moves", () =>
		run(
			Effect.gen(function* () {
				const room = yield* asks
				const written = yield* writeStored(room)

				const older = Str.replace(/,"considered":false,"opened":\{[^{}]*\}/, "")(written)
				const read = yield* readStored(Option.some(older))

				if (read.kind !== "ready") throw new Error("Expected a stored room")

				return { written, older, room, read: read.room }
			}),
		).then(({ written, older, room, read }) => {
			expect(older).not.toBe(written)
			expect(older).not.toContain('opened":{')
			expect(clockOf(read)).toEqual(clockOf(room))
		}))

	it("make at most one offer a turn, whether the player declines, lets it run out, or counters badly, and through storage", () =>
		run(
			Effect.gen(function* () {
				const proposed = (yield* asking).room
				// Let bot C decline first so only seat A remains pending.
				const offered = (yield* alarm(proposed)).room
				const time = yield* now
				const turn = turnOf(offered, "A")

				// The offer is seat A's to answer.
				if (turn.kind !== "responding") throw new Error("Expected an offer")

				const ends = {
					declined: answer(offered, "decline"),
					expired: Effect.map(alarm(offered), ({ room }) => room),
					countered: play(offered, "A", {
						kind: "respond-trade",
						expected: Option.getOrThrow(turn.counter),
						// In B's orientation: B gives 1 ore (for its city!) to get 1 grain.
						response: { kind: "countered", terms: { give: one("ore"), receive: one("grain") } },
					}),
					stored: Effect.gen(function* () {
						const written = yield* writeStored(offered)
						const read = yield* readStored(Option.some(written))

						// A room this code stored always reads.
						if (read.kind !== "ready") throw new Error("Expected a stored room")

						return yield* Effect.flatMap(arm(read.room), room => answer(room, "decline"))
					}),
				}

				return yield* Effect.forEach(
					Record.toEntries(ends),
					Effect.fn(function* ([name, end]) {
						yield* at(time)

						return [name, yield* Effect.flatMap(end, offersThrough)] as const
					}),
					{ concurrency: 1 },
				)
			}),
		).then(results => {
			expect(results).toHaveLength(4)

			for (const [name, { offers, rejected, last, room }] of results) {
				// No second offer is made on the same turn.
				expect(offers, name).toBe(0)
				expect(rejected, name).toEqual([])
				expect(Option.map(last, ({ kind }) => kind)).toEqual(Option.some("end-turn"))
				expect(askedOf(room), name).toEqual([])
			}
		}))

	it("may offer again on their next turn", () =>
		run(
			Effect.gen(function* () {
				const proposed = (yield* asking).room
				const afterC = (yield* alarm(proposed)).room

				const ended = yield* Effect.flatMap(answer(afterC, "decline"), room =>
					botThrough(room, "B"),
				)

				const round = yield* botThrough(ended.room, "C")
				const own = yield* playThrough(round.room, "A")
				const roll = yield* alarm(own)
				const hands = { A: hand({ grain: 2 }), B: nearCity, C: zero }

				return yield* alarm(rig(roll.room, hands))
			}),
		).then(({ room, moves }) => {
			expect(moves).toMatchObject([{ seat: "B", kind: "propose-trade", accepted: true }])
			expect(Option.map(offerOf(room), ({ from }) => from)).toEqual(Option.some("B"))
			expect(askedOf(room)).toEqual(["B"])
		}))

	it("answer another bot's offer a while after it arrives, with no trade clock when no present player owes it", () =>
		run(
			Effect.gen(function* () {
				const base = yield* botTurn({ A: zero, B: nearCity, C: hand({ grain: 2, ore: 3 }) })
				const noHuman = yield* away(base, ["A"])
				const offered = yield* alarm(noHuman)
				const time = yield* now
				// Stand-in answers in seat order: absent A first, then bot C.
				const aDeclined = yield* alarm(offered.room)
				const cAnswered = yield* alarm(aDeclined.room)

				return { offered, time, aDeclined, cAnswered, after: yield* now }
			}),
		).then(({ offered, time, aDeclined, cAnswered, after }) => {
			expect(Option.map(offerOf(offered.room), ({ from }) => from)).toEqual(Option.some("B"))
			expect(clockOf(offered.room).side).toEqual(Option.none())
			expect(aDeclined.moves).toEqual([
				{ seat: "A", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(after).toBe(time + 2 * rules.pace)
			expect(cAnswered.moves).toMatchObject([
				{ seat: "C", kind: "respond-trade", cause: "stand", accepted: true },
			])
		}))

	it("accept a player's fair offer a while after it arrives, and confirming earns the turn bonus", () =>
		run(
			Effect.gen(function* () {
				const fair = { give: one("grain"), receive: one("wool") }
				const hands = { A: hand({ grain: 2 }), B: nearCity, C: zero }
				const base = yield* placedWith(["A"], 2)

				const offered = yield* Effect.flatMap(rolled(base), room =>
					proposes(rig(room, hands), fair),
				)

				const from = yield* now
				const answered = yield* alarm(offered)
				const answeredAt = yield* now
				const offering = turnOf(answered.room, "A")

				if (offering.kind !== "offering") throw new Error("Expected offering")

				const confirmB = Option.getOrThrow(
					Array.findFirst(offering.confirmations, ({ partner }) => partner === "B"),
				)

				const confirmed = yield* play(answered.room, "A", confirmB)

				return { from, answered, waited: answeredAt - from, confirmed }
			}),
		).then(({ from, answered, waited, confirmed }) => {
			expect(waited).toBe(rules.pace)
			expect(answered.moves).toEqual([
				{ seat: "B", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(actionOf(answered.room)).toEqual(
				Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(handOf(confirmed, "A")).toEqual(hand({ grain: 1, wool: 1 }))
			expect(handOf(confirmed, "B")).toEqual(hand({ grain: 2, wool: 2, ore: 3 }))
			expect(actionOf(confirmed)).toEqual(
				Option.some({
					seat: "A",
					kind: "confirm-trade",
					auto: false,
					partner: Option.some("B"),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			// Confirming earns the 15 s turn bonus.
			expect(mainTimer(confirmed)).toEqual({ kind: "running", deadline: from + 60_000 + 15_000 })
		}))

	it("have their offer declined by a player who blocks them, whose block does not hold up their next move", () =>
		run(
			Effect.gen(function* () {
				const waiting = yield* asks
				yield* TestClock.adjust(rules.pace / 2)

				const blocked = yield* human(waiting, "A", {
					kind: "block-trades",
					id: nextId++,
					seats: ["B", "C"],
					blocked: true,
				})

				const offered = yield* alarm(blocked)
				const time = yield* now
				const declined = yield* alarm(offered.room)

				return { waiting, blocked, offered, time, declined, after: yield* now }
			}),
		).then(({ waiting, blocked, offered, time, declined, after }) => {
			expect(dueOf(clockOf(blocked))).toEqual(dueOf(clockOf(waiting)))
			expect(Option.map(offerOf(offered.room), ({ from }) => from)).toEqual(Option.some("B"))
			expect(turnOf(offered.room, "A")).toEqual({ kind: "none" })
			expect(after).toBe(time + rules.pace)
			expect(declined.moves).toEqual([
				{ seat: "A", kind: "respond-trade", cause: "stand", accepted: true },
			])
		}))

	it("never trade for a player who is away", () =>
		run(
			Effect.gen(function* () {
				const hands = { A: hand({ grain: 2 }), B: nearCity, C: zero }
				const base = yield* placed(["A", "B", "C"])

				// Seat B is away when seat A's fair offer reaches it.
				const absentA = yield* Effect.flatMap(rolled(rig(base, hands)), room => away(room, ["B"]))
				const offered = yield* proposes(absentA, { give: one("grain"), receive: one("wool") })
				const refused = yield* alarm(offered)

				// Seat B is also away on its own turn and never proposes a trade.
				const next = yield* playThrough(base, "A")
				const absentB = yield* away(next, ["B"])

				const acting = rig((yield* alarm(absentB)).room, {
					A: hand({ grain: 3 }),
					B: nearCity,
					C: hand({ grain: 3 }),
				})

				const rest = yield* botThrough(acting, "B")

				return { refused, moves: rest.moves }
			}),
		).then(({ refused, moves }) => {
			expect(refused.moves).toEqual([
				{ seat: "B", kind: "respond-trade", cause: "stand", accepted: true },
			])
			// Seat B declined, so no confirmation is available to seat A.
			const offering = turnOf(refused.room, "A")

			if (offering.kind !== "offering") throw new Error("Expected offering")
			expect(offering.confirmations).toEqual([])

			expect(Array.map(moves, ({ kind }) => kind)).not.toContain("propose-trade")
			expect(Array.every(moves, ({ accepted }) => accepted)).toBe(true)
			expect(Array.map(moves, ({ kind }) => kind)).toContain("end-turn")
		}))

	it("keep an offer open to a player for as long as nobody is connected, with the time it had left", () =>
		run(
			Effect.gen(function* () {
				const proposed = (yield* asking).room
				const offered = (yield* alarm(proposed)).room
				const time = yield* now
				const empty = pause({ room: offered, now: time + 4_000 })
				yield* at(time + 30 * 60_000)
				const idle = yield* catchUp(empty)
				const back = yield* admit({ room: empty, seat: "A", join: false })

				return { empty, idle, back, returned: yield* now }
			}),
		).then(({ empty, idle, back, returned }) => {
			expect(idle.room).toBe(empty)
			expect(Option.map(offerOf(back.room), ({ from, terms: t }) => ({ from, terms: t }))).toEqual(
				Option.some({ from: "B", terms }),
			)
			expect(sideDeadline(back.room)).toBe(returned + rules.trade - rules.pace - 4_000)
			expect(askedOf(back.room)).toEqual(["B"])
		}))
})

describe("blocked trades", () => {
	const terms = { give: one("lumber"), receive: one("ore") }

	const blocks = (
		room: RoomState,
		seat: SeatId,
		seats: ReadonlyArray<SeatId>,
		blocked: boolean = true,
	) => human(room, seat, { kind: "block-trades", id: nextId++, seats, blocked })

	const proposes = (room: RoomState) => {
		const turn = turnOf(room, "A")

		// Every caller has seat A free to trade.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		return play(room, "A", {
			kind: "propose-trade",
			expected: Option.getOrThrow(turn.proposal),
			terms,
		})
	}

	/** Seat A after its roll, with lumber to give. Seats B and C can both pay. */
	const table = Effect.gen(function* () {
		const base = yield* placed(["A", "B", "C"])

		return yield* rolled(
			rig(base, { A: hand({ lumber: 4 }), B: hand({ ore: 2 }), C: hand({ ore: 2 }) }),
		)
	})

	/** What each of the others answered to the open offer; none once it closed. */
	const answersOf = (room: RoomState) => {
		const view = viewFor({ room, viewer: "A" })

		return view.kind === "playing" && view.view.phase.kind === "actions"
			? Option.map(view.view.phase.offer, ({ responses }) =>
					Array.map(responses, ({ seat, response }) => `${seat} ${response.kind}`),
				)
			: Option.none()
	}

	it("ask nothing of the player who blocks, whose decline follows a while later and looks like any other", () =>
		run(
			Effect.gen(function* () {
				const offered = yield* Effect.flatMap(table, room => blocks(room, "B", ["A"])).pipe(
					Effect.flatMap(proposes),
				)

				return { offered, declined: yield* alarm(offered), time: yield* now }
			}),
		).then(({ offered, declined, time }) => {
			expect(turnOf(offered, "B")).toEqual({ kind: "none" })
			expect(turnOf(offered, "C")).toMatchObject({
				kind: "responding",
				current: { kind: "pending" },
			})
			expect(answersOf(offered)).toEqual(Option.some(["B pending", "C pending"]))

			// Only the player who blocks is told that they do not owe an answer.
			expect(clocksFor({ room: offered, now: 0, viewer: "B" })[0]?.seats).toEqual(["C", "A"])

			for (const viewer of ["A", "C"] as const)
				expect(clocksFor({ room: offered, now: 0, viewer })[0]?.seats).toEqual(["B", "C", "A"])

			expect(time).toBe(rules.pace)
			expect(declined.moves).toEqual([
				{ seat: "B", kind: "respond-trade", cause: "stand", accepted: true },
			])
			expect(declined.room.version).toBe(offered.version + 1)
			expect(Option.map(actionOf(declined.room), ({ seat, auto }) => ({ seat, auto }))).toEqual(
				Option.some({ seat: "B", auto: false }),
			)
			expect(answersOf(declined.room)).toEqual(Option.some(["B declined", "C pending"]))
			expect(turnOf(declined.room, "B")).toEqual({ kind: "none" })
		}))

	it("close an offer that every other player blocks", () =>
		run(
			Effect.gen(function* () {
				let room = yield* table
				room = yield* blocks(room, "B", ["A", "C"])
				room = yield* blocks(room, "C", ["A", "B"])
				const offered = yield* proposes(room)
				const first = yield* alarm(offered)
				const second = yield* alarm(first.room)

				return { second, time: yield* now }
			}),
		).then(({ second, time }) => {
			expect(time).toBe(2 * rules.pace)
			expect(answersOf(second.room)).toEqual(Option.none())
			expect(turnOf(second.room, "A").kind).toBe("actions")
		}))

	it("decline an offer already on the table at once, even one the player accepted", () =>
		run(
			Effect.gen(function* () {
				const offered = yield* Effect.flatMap(table, proposes)
				const turn = turnOf(offered, "B")

				if (turn.kind !== "responding") throw new Error("Expected an offer")
				const accepted = yield* play(offered, "B", Option.getOrThrow(turn.accept))
				const declined = yield* play(offered, "B", turn.decline)

				return Array.map(
					[
						[offered, yield* blocks(offered, "B", ["A"])],
						[accepted, yield* blocks(accepted, "B", ["A"])],
						// An answer that already says no is not given twice.
						[declined, yield* blocks(declined, "B", ["A"])],
					] as const,
					([before, after]) => ({
						versions: after.version - before.version,
						answers: answersOf(after),
						turn: turnOf(after, "B").kind,
						moved: Option.map(actionOf(after), ({ seat, kind, auto }) => ({ seat, kind, auto })),
					}),
				)
			}),
		).then(results => {
			const declined = {
				answers: Option.some(["B declined", "C pending"]),
				turn: "none",
				moved: Option.some({ seat: "B", kind: "respond-trade", auto: false }),
			}

			expect(results).toEqual([
				{ ...declined, versions: 1 },
				{ ...declined, versions: 1 },
				{ ...declined, versions: 0 },
			])
		}))

	it("add up press by press, never move the table, and let offers through again", () =>
		run(
			Effect.gen(function* () {
				const room = yield* table
				const one = yield* blocks(room, "B", ["A"])
				const both = yield* blocks(one, "B", ["C", "B"])
				const again = yield* blocks(both, "B", ["C"])
				const open = yield* blocks(again, "B", ["A"], false)

				return { room, one, both, again, open, offered: yield* proposes(open) }
			}),
		).then(({ room, one, both, again, open, offered }) => {
			const blocked = (of: RoomState) => blockedBy({ room: of, seat: "B" })

			expect(Array.map([room, one, both, again, open], blocked)).toEqual([
				[],
				["A"],
				["A", "C"],
				["A", "C"],
				["C"],
			])
			expect(open.version).toBe(room.version)
			expect(clockOf(open)).toEqual(clockOf(room))

			for (const viewer of ["A", "C"] as const)
				expect(viewFor({ room: both, viewer })).toEqual(viewFor({ room, viewer }))
			expect(turnOf(offered, "B").kind).toBe("responding")
		}))

	it("wait for the game to start", () =>
		run(
			Effect.gen(function* () {
				const message: ClientMessage = {
					kind: "block-trades",
					id: nextId++,
					seats: ["A"],
					blocked: true,
				}

				return (yield* handle({ room: lobbyOf(["A", "B"]), seat: "B", message })).outcome
			}),
		).then(outcome => {
			expect(outcome).toEqual(Result.fail({ kind: "wrong-phase" }))
		}))
})

describe("rejected room moves", () => {
	it("retries a rejected playout move after a whole turn clock instead of stalling", () => {
		draws.length = 0
		let stale = Option.none<TurnAttempt>()
		let sabotage = true

		// The first playout move is a stale roll, which the room must reject.
		const flaky = Layer.succeed(Bot, {
			decide: view => {
				if (sabotage && view.kind === "playing" && view.view.turn.kind === "actions") {
					sabotage = false

					return Effect.succeed(stale)
				}

				return decide(view)
			},
		})

		return Effect.runPromise(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const before = turnOf(base, "A")

				// Play starts with seat A before its roll.
				if (before.kind !== "awaiting-roll") throw new Error("Expected a roll")
				stale = Option.some(before.roll)
				let room = yield* Effect.flatMap(rolled(base), next => away(next, ["A"]))
				const first = yield* alarm(room)
				room = first.room
				const retryAt = Option.getOrThrow(dueOf(clockOf(room))).at
				const second = yield* alarm(room)

				return { first: first.moves, retryAt, second: second.moves }
			}).pipe(
				Effect.provide([entropy, Layer.succeed(RoomClocks, rules), flaky, TestClock.layer()]),
			),
		).then(result => {
			expect(result.first).toEqual([{ seat: "A", kind: "roll", cause: "bot", accepted: false }])
			expect(result.retryAt).toBe(rules.pace + turnTime)
			expect(result.second.length).toBeGreaterThan(0)
			expect(Array.every(result.second, move => move.accepted)).toBe(true)
		})
	})
})

describe("seven clocks", () => {
	it("pauses the turn clock through a shared discard window and the robber, and the bot discards for every seat still owing", () =>
		run(
			Effect.gen(function* () {
				const placedRoom = yield* placed(["A", "B", "C", "D"])

				let room = rig(placedRoom, {
					A: hand({ ore: 1 }),
					B: hand({ lumber: 9 }),
					C: hand({ grain: 9 }),
					D: hand({ wool: 4, brick: 4, ore: 1 }),
				})

				scriptSeven()
				room = yield* rolled(room)
				const opened = room

				// Seat B discards itself; seats C and D let the window run out.
				yield* at(5_000)
				const own = yield* choice(room, "B")
				room = yield* play(room, "B", own)
				const afterOwn = room
				const expired = yield* alarm(room)
				room = expired.room
				const robber = room
				const moved = yield* alarm(room)
				room = moved.room

				const rest = []

				while (Option.isSome(clockOf(room).side)) {
					const next = yield* alarm(room)
					rest.push(...next.moves)
					room = next.room
				}

				return { opened, afterOwn, expired, robber, moved, rest, room, end: yield* now }
			}),
		).then(result => {
			const { opened, afterOwn, expired, robber, moved, rest, room, end } = result

			expect(publicClocks({ room: opened, now: 0 })).toEqual([
				{
					decision: "discard",
					seats: ["B", "C", "D"],
					timer: { kind: "running", deadline: 15_000, left: 15_000 },
				},
				{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 60_000 } },
			])
			expect(dueOf(clockOf(opened))).toEqual(Option.some({ at: 15_000, which: "side" }))

			// One shared window: seat B's discard keeps its deadline.
			expect(sideDeadline(afterOwn)).toBe(15_000)
			expect(publicClocks({ room: afterOwn, now: 5_000 })[0]?.seats).toEqual(["C", "D"])
			expect(mainTimer(afterOwn)).toEqual({ kind: "paused", left: 60_000 })

			expect(expired.moves).toEqual([
				{ seat: "C", kind: "discard", cause: "side", accepted: true },
				{ seat: "D", kind: "discard", cause: "side", accepted: true },
			])
			// Each discard is a version of its own, so every seat is shown whose cards went back.
			expect(
				Array.map([...expired.passed, expired.room], room => ({
					version: room.version,
					seat: Option.getOrThrow(actionOf(room)).seat,
				})),
			).toEqual([
				{ version: afterOwn.version + 1, seat: "C" },
				{ version: afterOwn.version + 2, seat: "D" },
			])
			expect(Option.getOrThrow(sideOf(robber)).key.decision).toBe("robber")
			expect(sideDeadline(robber)).toBe(15_000 + 10_000)
			expect(mainTimer(robber)).toEqual({ kind: "paused", left: 60_000 })

			expect(moved.moves).toEqual([
				{ seat: "A", kind: "move-robber", cause: "side", accepted: true },
			])
			expect(
				Array.every(rest, move => move.kind === "choose-victim" && move.cause === "side"),
			).toBe(true)

			// The turn clock resumes with all 60 s it held when the seven paused it. Discard, robber,
			// and victim clocks mark no seat absent.
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: end + 60_000 })
			expect(absentOf(room)).toEqual([])
		}))
})

describe("trade clock", () => {
	it("runs 15 s, keeps its deadline across responses, resets on replacement, does not pause the turn, and cancels the offer", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))

				const turn = turnOf(room, "A")

				// Seat A holds ordinary actions after its roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(turn.proposal),
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const offered = room

				yield* at(5_000)
				const response = turnOf(room, "B")

				// Seat B answers the offer with a counter (terms in A's orientation).
				if (response.kind !== "responding") throw new Error("Expected a response")

				room = yield* play(room, "B", {
					kind: "respond-trade",
					expected: Option.getOrThrow(response.counter),
					response: {
						kind: "countered",
						terms: { give: hand({ lumber: 2 }), receive: one("ore") },
					},
				})
				const countered = room

				// Seat A replaces the offer at 7 s, opening a fresh 15 s clock.
				yield* at(7_000)
				const offering = turnOf(room, "A")

				if (offering.kind !== "offering") throw new Error("Expected offering")

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(offering.replace),
					terms: { give: hand({ lumber: 2 }), receive: one("ore") },
				})
				const replaced = room
				const expired = yield* alarm(room)

				return { offered, countered, replaced, expired }
			}),
		).then(result => {
			const { offered, countered, replaced, expired } = result

			// Seat A's proposal earned no time; the offer runs beside the turn clock.
			expect(mainTimer(offered)).toEqual({ kind: "running", deadline: 60_000 })
			expect(sideDeadline(offered)).toBe(15_000)
			expect(publicClocks({ room: offered, now: 0 })[0]).toEqual({
				decision: "trade",
				seats: ["B", "C", "A"],
				timer: { kind: "running", deadline: 15_000, left: 15_000 },
			})
			expect(dueOf(clockOf(offered))).toEqual(Option.some({ at: 15_000, which: "side" }))

			// A response does not reset the trade clock; only pending seats and offeror remain.
			expect(sideDeadline(countered)).toBe(15_000)
			expect(publicClocks({ room: countered, now: 5_000 })[0]?.seats).toEqual(["C", "A"])
			expect(mainTimer(countered)).toEqual({ kind: "running", deadline: 60_000 })

			// Replacing the offer gets a new openedRevision and a fresh 15 s clock.
			expect(sideDeadline(replaced)).toBe(22_000)
			expect(publicClocks({ room: replaced, now: 7_000 })[0]?.seats).toEqual(["B", "C", "A"])

			// The offer is cancelled by the room, not answered by the bot.
			expect(expired.moves).toEqual([
				{ seat: "A", kind: "close-trade", cause: "side", accepted: true },
			])
			expect(actionOf(expired.room)).toEqual(
				Option.some({
					seat: "A",
					kind: "close-trade",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			)
			expect(sideOf(expired.room)).toEqual(Option.none())
			expect(mainTimer(expired.room)).toEqual({ kind: "running", deadline: 60_000 })
			expect(absentOf(expired.room)).toEqual([])
			expect(dueOf(clockOf(expired.room))).toEqual(Option.some({ at: 60_000, which: "main" }))
		}))

	it("cancels an open offer when the turn runs out, and ends the turn with it", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))
				yield* at(55_000)
				const turn = turnOf(room, "A")

				if (turn.kind !== "actions") throw new Error("Expected actions")

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(turn.proposal),
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const offered = room
				const expired = yield* alarm(room)

				return { offered, expired }
			}),
		).then(({ offered, expired }) => {
			// The turn clock runs out at 60 s, before the offer's 70 s.
			expect(dueOf(clockOf(offered))).toEqual(Option.some({ at: 60_000, which: "main" }))
			expect(expired.moves).toEqual([
				{ seat: "A", kind: "close-trade", cause: "main", accepted: true },
				{ seat: "A", kind: "end-turn", cause: "main", accepted: true },
			])
			expect(Option.getOrThrow(mainOf(expired.room))).toMatchObject({ decision: "roll", seat: "B" })
			expect(absentOf(expired.room)).toEqual([])
		}))
})

describe("development card clocks", () => {
	it("gives each free road its own 10 s while the turn clock waits", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(deal(base, "A", "road-building"))
				const turn = turnOf(room, "A")

				// Seat A holds its Road Building card after the roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")

				const card = Option.getOrThrow(
					Array.findFirst(turn.plays, play => play.kind === "play-road-building"),
				)

				yield* at(2_000)
				room = yield* play(room, "A", card)
				const first = room
				const expired = yield* alarm(room)
				room = expired.room
				const second = room
				const roads = turnOf(room, "A")

				// One free road is left.
				if (roads.kind !== "free-roads") throw new Error("Expected a free road")
				yield* at(14_000)
				room = yield* play(room, "A", Array.getUnsafe(roads.roads, 0))

				return { first, expired, second, room }
			}),
		).then(result => {
			const { first, expired, second, room } = result

			// Playing the card earned 15 s, then the free roads pause the turn clock.
			expect(mainTimer(first)).toEqual({ kind: "paused", left: 58_000 + 15_000 })
			expect(sideDeadline(first)).toBe(12_000)
			expect(expired.moves).toEqual([
				{ seat: "A", kind: "free-road", cause: "side", accepted: true },
			])
			expect(sideDeadline(second)).toBe(22_000)
			expect(mainTimer(second)).toEqual({ kind: "paused", left: 73_000 })

			// The last free road ends the sub-decision; a forced free road earns no time. A free-road
			// clock marks no seat absent.
			expect(sideOf(room)).toEqual(Option.none())
			expect(absentOf(room)).toEqual([])
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: 14_000 + 73_000 })
		}))
})

describe("paused rooms", () => {
	const gap = 50 * 60_000

	/** How long before its deadline the last player leaves. */
	const before = 120

	/** Seat A's open offer to seat B, after its roll. */
	const offering = Effect.fn(function* (base: RoomState) {
		const room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))
		const turn = turnOf(room, "A")

		// Seat A holds ordinary actions after its roll.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		return yield* play(room, "A", {
			kind: "propose-trade",
			expected: Option.getOrThrow(turn.proposal),
			terms: { give: one("lumber"), receive: one("ore") },
		})
	})

	const seven = Effect.fn(function* (hands: Partial<Record<SeatId, typeof zero>>) {
		const base = yield* placed(["A", "B", "C"])
		scriptSeven()

		return yield* rolled(rig(base, hands))
	})

	const few = { A: one("ore"), B: one("ore"), C: one("ore") }

	/** A room waiting on each kind of deadline, and what is due there. */
	const kinds = [
		["a placement", started(["A", "B", "C"]), "main"],
		["a roll", placed(["A", "B", "C"]), "main"],
		["a running turn", Effect.flatMap(placed(["A", "B", "C"]), rolled), "main"],
		["a robber, with the turn paused", seven(few), "side"],
		[
			"a discard window, with the turn paused",
			seven({ ...few, B: hand({ lumber: 9 }), C: hand({ grain: 9 }) }),
			"side",
		],
		[
			"a trade offer, with the turn running",
			Effect.flatMap(placed(["A", "B", "C"]), offering),
			"side",
		],
		[
			"a bot's playout",
			placed(["A", "B", "C"]).pipe(
				Effect.flatMap(base => rolled(rig(base, { A: hand({ lumber: 16 }) }))),
				Effect.flatMap(room => away(room, ["A"])),
			),
			"bot",
		],
		[
			"a stand-in",
			placed(["A", "B", "C"]).pipe(
				Effect.flatMap(base => away(base, ["B"])),
				Effect.flatMap(offering),
			),
			"stand",
		],
	] as const

	/** The public clocks by the time they have left, whatever their deadlines. */
	const leftOf = (room: RoomState, time: number) =>
		Array.map(publicClocks({ room, now: time }), ({ decision, seats, timer }) => ({
			decision,
			seats,
			left: timer.kind === "bot" ? Option.none() : Option.some(timer.left),
			kind: timer.kind,
		}))

	it.each(kinds)(
		"hold %s for as long as nobody is connected, then continue with exactly the time it had left",
		(_label, waiting, which) =>
			run(
				Effect.gen(function* () {
					const room = yield* waiting
					const due = Option.getOrThrow(dueOf(clockOf(room)))
					expect(due.which).toBe(which)

					return yield* alarm(room)
				}),
			).then(unpaused =>
				run(
					Effect.gen(function* () {
						expect(unpaused.moves.length).toBeGreaterThan(0)
						const room = yield* waiting
						const since = Option.getOrThrow(dueOf(clockOf(room))).at - before
						yield* at(since)
						const empty = pause({ room, now: since })
						const shown = leftOf(room, since)

						// Only its deletion can wake the room, whatever its clocks say.
						expect(wakeOf({ room: empty, rules })).toEqual(Option.some(since + rules.cleanup))
						yield* at(since + gap)
						const idle = yield* catchUp(empty)
						expect(idle.room).toBe(empty)
						expect(idle.moves).toEqual([])

						// Seat C is never absent in these rooms, so any socket of its player resumes the game.
						const back = yield* admit({ room: empty, seat: "C", join: false })
						expect(back.moves).toEqual([])
						expect(back.room.emptySince).toEqual(Option.none())
						expect(leftOf(back.room, since + gap)).toEqual(shown)
						expect(wakeOf({ room: back.room, rules })).toEqual(Option.some(since + gap + before))

						yield* at(since + gap + before - 1)
						const early = yield* catchUp(back.room)
						expect(early.moves).toEqual([])

						yield* at(since + gap + before)
						const due = yield* alarm(back.room)
						expect(due.moves).toEqual(unpaused.moves)
						expect(viewFor({ room: due.room, viewer: "C" })).toEqual(
							viewFor({ room: unpaused.room, viewer: "C" }),
						)
					}),
				),
			),
	)

	it("resume for an absent seat only when its player joins, who then gets a fresh clock", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const turn = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				const since = yield* now
				const empty = pause({ room: yield* away(turn, ["A"]), now: since })
				yield* at(since + gap)
				const own = yield* choice(empty, "A")
				const message = submit(own)

				return {
					empty,
					since,
					reconnected: yield* admit({ room: empty, seat: "A", join: false }),
					refused: yield* handle({ room: empty, seat: "A", message }),
					joined: yield* admit({ room: empty, seat: "A", join: true }),
				}
			}),
		).then(({ empty, since, reconnected, refused, joined }) => {
			expect(reconnected.room).toBe(empty)
			expect(refused.caught.room).toBe(empty)
			expect(refused.outcome).toEqual(Result.fail({ kind: "absent" }))

			expect(joined.moves).toEqual([])
			expect(absentOf(joined.room)).toEqual([])
			expect(joined.room.emptySince).toEqual(Option.none())
			expect(mainTimer(joined.room)).toEqual({
				kind: "running",
				deadline: since + gap + turnTime,
			})
		}))

	it("keep the time they were first empty, and change nothing when they never were", () => {
		const lobby = lobbyOf(["A", "B"])
		const empty = pause({ room: lobby, now: 5_000 })

		expect(wakeOf({ room: lobby, rules })).toEqual(Option.none())
		expect(wakeOf({ room: empty, rules })).toEqual(Option.some(5_000 + rules.cleanup))
		expect(pause({ room: empty, now: 9_000 })).toBe(empty)
		expect(resume({ room: empty, now: 9_000 })).toEqual(lobby)
		expect(resume({ room: lobby, now: 9_000 })).toBe(lobby)
	})
})

describe("stored rooms", () => {
	it("give a room stored before clocks fresh clocks when it loads, and rearming changes nothing", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])

				// A record from before clocks reads with idle clocks.
				const read = withClock({ room: yield* rolled(base), clock: idleClock })
				yield* at(42_000)
				const armed = yield* arm(read)

				return { armed, again: yield* arm(armed) }
			}),
		).then(({ armed, again }) => {
			// Seat A's turn after its roll gets a fresh 60 s from the moment the room loaded.
			expect(mainTimer(armed)).toEqual({ kind: "running", deadline: 42_000 + 60_000 })
			expect(clockChanged({ before: clockOf(armed), after: clockOf(again) })).toBe(false)
		}))
})

describe("arming", () => {
	it("changes nothing for a running clock past its deadline, beside an open offer", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))
				const turn = turnOf(room, "A")

				// Seat A holds ordinary actions after its roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")
				yield* at(55_000)

				room = yield* play(room, "A", {
					kind: "propose-trade",
					expected: Option.getOrThrow(turn.proposal),
					terms: { give: one("lumber"), receive: one("ore") },
				})

				// A cold wake after both deadlines, before the alarm ran.
				yield* at(80_000)

				return { room, armed: yield* arm(room) }
			}),
		).then(({ room, armed }) => {
			expect(clockOf(armed)).toEqual(clockOf(room))
			expect(clockChanged({ before: clockOf(room), after: clockOf(armed) })).toBe(false)
		}))
})

describe("alarm order", () => {
	it("takes the earliest deadline, a turn clock before an offer's on a tie, and skips a paused clock", () => {
		const key = { decision: "turn", seat: "A", mark: 0 } as const
		const side = { key: { decision: "trade", mark: 1 }, deadline: 5_000 } as const

		expect(
			dueOf({
				main: Option.some({ key, timer: { kind: "running", deadline: 5_000 } }),
				side: Option.some(side),
				bot: Option.none(),
				standIn: Option.none(),
				idle: [],
			}),
		).toEqual(Option.some({ at: 5_000, which: "main" }))
		expect(
			dueOf({
				main: Option.some({ key, timer: { kind: "paused", left: 1_000 } }),
				side: Option.some(side),
				bot: Option.none(),
				standIn: Option.none(),
				idle: [],
			}),
		).toEqual(Option.some({ at: 5_000, which: "side" }))
		expect(
			dueOf({
				main: Option.none(),
				side: Option.some(side),
				bot: Option.some({
					key,
					next: Option.some(4_000),
					asked: [],
					considered: false,
					opened: Option.none(),
				}),
				standIn: Option.none(),
				idle: [],
			}),
		).toEqual(Option.some({ at: 4_000, which: "bot" }))
		expect(
			dueOf({
				main: Option.none(),
				side: Option.none(),
				bot: Option.some({
					key,
					next: Option.none(),
					asked: [],
					considered: false,
					opened: Option.none(),
				}),
				standIn: Option.none(),
				idle: [],
			}),
		).toEqual(Option.none())
		expect(
			dueOf({
				main: Option.some({ key, timer: { kind: "running", deadline: 5_000 } }),
				side: Option.none(),
				bot: Option.none(),
				standIn: Option.some(4_500),
				idle: [],
			}),
		).toEqual(Option.some({ at: 4_500, which: "stand" }))
	})
})
