import { decide } from "@settle/bots"
import {
	type DevelopmentCard,
	Game,
	type SeatId,
	type SetupAttempt,
	type TurnAttempt,
} from "@settle/game-engine"
import { createBaseBoard, Resource } from "@settle/game-model"
import { type ClientMessage, LastAction } from "@settle/protocol"
import { Array, Clock, Effect, Layer, Option, Record, Result, String as Str } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import {
	absentOf,
	botsOf,
	clockChanged,
	clockOf,
	defaultClockRules,
	dueOf,
	idleClock,
	mainOf,
	overBotsOf,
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
import {
	admit,
	arm,
	Bot,
	botView,
	catchUp,
	claim,
	handle,
	heuristicBot,
	type RoomMove,
} from "./timeouts"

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

/** Jumps to the room's earliest deadline and runs the alarm there. */
const alarm = Effect.fn(function* (room: RoomState) {
	const due = Option.getOrThrow(dueOf(clockOf(room)))
	yield* TestClock.setTime(due.at)

	return yield* catchUp(room)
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
		createRoom({ board, hash: hashOf("A") }),
		(room, seat) => Result.getOrThrow(claimSeat({ room, hash: hashOf(seat), held: [] })).room,
	)

/** A started room: the host starts it at the current time. */
const started = (seats: ReadonlyArray<SeatId>) =>
	human(lobbyOf(seats), "A", { kind: "start", id: nextId++ })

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
			turn: 60_000,
			turnCap: 90_000,
			robber: 10_000,
			victim: 10_000,
			freeRoad: 10_000,
			trade: 10_000,
			discard: 15_000,
			pace: 500,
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
			"counter-trade",
			"close-trade",
		] as const)
			expect(rules.actionBonus[kind]).toBe(0)

		for (const kind of [
			"build",
			"buy-development",
			"maritime",
			"play-knight",
			"accept-trade",
		] as const)
			expect(rules.actionBonus[kind]).toBe(15_000)

		const short = scaledClockRules(0.1)
		expect(short).toMatchObject({
			roll: 1_000,
			turn: 6_000,
			pace: 50,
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

describe("placement clock", () => {
	it("gives each placement turn 180 s, then the bot places both pieces half a second apart", () =>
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

			// The settlement goes at the deadline itself; the bot then waits one pace.
			expect(first.moves).toEqual([
				{ seat: "A", kind: "place-settlement", cause: "bot", accepted: true },
			])
			expect(publicClocks({ room: first.room, now: 180_000 })).toEqual([
				{ decision: "placement", seats: ["A"], timer: { kind: "bot" } },
			])
			expect(clockOf(first.room).bot).toEqual(
				Option.some({
					key: { decision: "placement", seat: "A", mark: 0 },
					cards: true,
					asked: [],
					next: Option.some(180_500),
				}),
			)

			expect(second.moves).toEqual([
				{ seat: "A", kind: "place-road", cause: "bot", accepted: true },
			])
			expect(after).toBe(180_500)

			// Seat B's placement turn has its own full clock. The placement clock running out marked
			// seat A absent, as a turn clock does: its sockets are closed for inactivity.
			expect(clockOf(second.room).bot).toEqual(Option.none())
			expect(mainTimer(second.room)).toEqual({ kind: "running", deadline: 180_500 + 180_000 })
			expect(absentOf(first.room)).toEqual(["A"])
			expect(absentOf(second.room)).toEqual(["A"])
			expect(socketFate({ room: second.room, ...hashOfSeat("A") })).toBe("inactive")
		}))

	it("plays the last seat's second placement turn at pace, with no clock, after its first ran out", () =>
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
			expect(dueOf(clockOf(room))).toEqual(Option.some({ at: 180_500 + rules.pace, which: "bot" }))
			expect(publicClocks({ room, now: 180_500 })).toEqual([
				{ decision: "placement", seats: ["C"], timer: { kind: "bot" } },
			])
			expect(third.moves).toEqual([
				{ seat: "C", kind: "place-settlement", cause: "bot", accepted: true },
			])
		}))
})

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
			expect(actionOf(expired.room)).toEqual(Option.some({ seat: "A", kind: "roll", auto: true }))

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
			expect(actionOf(room)).toEqual(Option.some({ seat: "A", kind: "roll", auto: false }))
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
			expect(actionOf(caught.room)).toEqual(Option.some({ seat: "A", kind: "roll", auto: true }))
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
						...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "B")),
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
				let room = yield* rolled(rig(base, { B: hand({ ore: 2 }) }))
				const before = mainTimer(room)
				const turn = turnOf(room, "B")

				// A seat other than the active one may offer the active seat a trade.
				if (turn.kind !== "proposing") throw new Error("Expected a proposal")
				yield* at(1_000)

				room = yield* play(room, "B", {
					kind: "propose-trade",
					...Array.getUnsafe(turn.proposals, 0),
					terms: { give: one("ore"), receive: one("lumber") },
				})

				return [before, mainTimer(room)]
			}),
		).then(timers => {
			expect(timers).toEqual([
				{ kind: "running", deadline: 60_000 },
				{ kind: "running", deadline: 60_000 },
			])
		}))

	it("hands an expired turn to the bot and marks the seat absent; the bot moves half a second apart and refuses the absent seat's own move", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				const times: number[] = []
				const moves = []
				const first = yield* alarm(room)
				room = first.room
				moves.push(...first.moves)
				const firstMove = yield* now
				times.push(firstMove)
				const absentAfterExpiry = absentOf(room)

				// Seat A's player acts between two bot moves. The seat is absent, so the room refuses it
				// and the bot keeps its pace.
				yield* at(firstMove + 200)
				const refused = yield* handle({ room, seat: "A", message: submit(maritime(room)) })
				room = refused.caught.room

				while (Option.isSome(clockOf(room).bot)) {
					const next = yield* alarm(room)
					room = next.room
					moves.push(...next.moves)
					const time = yield* now
					times.push(time)

					// The bot keeps playing A through B's whole turn as it would a present seat's: B's
					// roll runs B's clock. Stop once the turn has passed.
					if (Option.exists(mainOf(room), main => main.seat !== "A")) break
				}

				return { room, moves, times, absentAfterExpiry, refused }
			}),
		).then(result => {
			expect(result.absentAfterExpiry).toEqual(["A"])
			expect(result.refused.caught.moves).toEqual([])
			expect(result.refused.outcome).toEqual(Result.fail({ kind: "absent" }))
			expect(Array.getUnsafe(result.times, 0)).toBe(60_000)

			// Every later bot move is exactly one pace after the one before.
			for (const [index, time] of result.times.entries())
				if (index > 0) expect(time - Array.getUnsafe(result.times, index - 1)).toBe(rules.pace)

			expect(Array.every(result.moves, move => move.seat === "A" && move.accepted)).toBe(true)
			expect(Array.every(result.moves, move => move.cause === "bot")).toBe(true)
			expect(Array.last(result.moves).pipe(Option.map(move => move.kind))).toEqual(
				Option.some("end-turn"),
			)

			// The next seat's roll gets its normal clock, and A stays absent.
			expect(Option.getOrThrow(mainOf(result.room))).toEqual({
				decision: "roll",
				seat: "B",
				mark: 0,
			})
			expect(mainTimer(result.room)).toEqual({
				kind: "running",
				deadline: Option.getOrThrow(Array.last(result.times)) + 10_000,
			})
			expect(absentOf(result.room)).toEqual(["A"])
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

const paced = (times: ReadonlyArray<number>) =>
	Array.every(
		times,
		(time, index) => index === 0 || time - Array.getUnsafe(times, index - 1) === rules.pace,
	)

const hashOfSeat = (seat: SeatId) => ({ seat, hash: hashOf(seat) })

describe("absent seats", () => {
	it("marks a seat absent when its turn clock runs out, closes its sockets for inactivity, and shows it to every seat", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				const expired = yield* alarm(room)

				return { room, expired }
			}),
		).then(({ room, expired }) => {
			expect(absentOf(room)).toEqual([])
			expect(socketFate({ room, ...hashOfSeat("A") })).toBe("view")

			expect(absentOf(expired.room)).toEqual(["A"])
			expect(socketFate({ room: expired.room, ...hashOfSeat("A") })).toBe("inactive")
			expect(socketFate({ room: expired.room, ...hashOfSeat("B") })).toBe("view")
			expect(socketFate({ room: expired.room, seat: "B", hash: hashOf("C") })).toBe("removed")

			// The bot plays the turn at once; no turn clock runs for an absent seat.
			expect(expired.moves).toMatchObject([{ seat: "A", cause: "bot", accepted: true }])
			expect(clockOf(expired.room).main).toEqual(Option.none())
			expect(publicClocks({ room: expired.room, now: 60_000 })).toEqual([
				{ decision: "turn", seats: ["A"], timer: { kind: "bot" } },
			])
		}))

	it("ends the turn that ran out without a card play, leaving the seat's cards in its hand", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const dealt = deal(deal(base, "A", "road-building"), "A", "year-of-plenty")
				let room = yield* rolled(dealt)
				const offered = turnOf(room, "A")
				const expired = yield* alarm(room)
				const played = yield* botThrough(expired.room, "A")
				const moves = [...expired.moves, ...played.moves]

				return { offered, played, moves }
			}),
		).then(({ offered, played, moves }) => {
			// Both cards could be played when the turn clock ran out.
			expect(offered.kind === "actions" ? offered.plays.length : 0).toBeGreaterThan(0)
			expect(Array.some(moves, move => Str.startsWith("play-")(move.kind))).toBe(false)
			expect(Array.last(moves).pipe(Option.map(move => move.kind))).toEqual(Option.some("end-turn"))

			const ready =
				played.room.kind === "playing"
					? Array.findFirst(played.room.game.seats, seat => seat.id === "A").pipe(
							Option.map(seat => seat.development.ready),
						)
					: Option.none()

			expect(ready).toEqual(Option.some(["road-building", "year-of-plenty"]))
		}))

	it("plays an absent seat's next roll and whole turn at pace, without waiting for its clocks", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = (yield* alarm(room)).room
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

			// The roll goes one pace after it arrived, then the turn, each one pace apart.
			expect(Array.getUnsafe(next.times, 0)).toBe(arrived + rules.pace)
			expect(paced(next.times)).toBe(true)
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

	it("discards for an absent seat one pace into a seven's window, while a present seat keeps the window's clock", () =>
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
			expect(dueOf(clockOf(opened))).toEqual(Option.some({ at: rules.pace, which: "stand" }))

			expect(stood.moves).toEqual([{ seat: "C", kind: "discard", cause: "stand", accepted: true }])

			// Seat B still owes, against the window's own deadline; no stand-in is due.
			expect(sideDeadline(afterStandIn)).toBe(15_000)
			expect(clockOf(afterStandIn).standIn).toEqual(Option.none())
			expect(publicClocks({ room: afterStandIn, now: rules.pace })[0]?.seats).toEqual(["B"])

			// Seat B's discard ends the window; present seat A moves the robber on its own clock.
			expect(Option.getOrThrow(sideOf(room)).key.decision).toBe("robber")
			expect(sideDeadline(room)).toBe(1_000 + rules.robber)
			expect(absentOf(room)).toEqual(["C"])
		}))

	it("runs no window clock when only absent seats owe a discard, discarding for each one pace apart; a rejoin between them stops the bot", () =>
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
				yield* at(rules.pace + 200)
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
			expect(clockOf(between).standIn).toEqual(Option.some(2 * rules.pace))

			// Seat C is back: no stand-in is due, and its discard runs a fresh window clock.
			expect(back.moves).toEqual([])
			expect(absentOf(back.room)).toEqual(["B"])
			expect(clockOf(back.room).standIn).toEqual(Option.none())
			expect(sideDeadline(back.room)).toBe(rules.pace + 200 + rules.discard)
			expect(socketFate({ room: back.room, ...hashOfSeat("C") })).toBe("view")
		}))

	it("declines an offer to an absent seat one pace after it arrives, not when the offer's clock would run out", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* away(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }), ["B"])
				room = yield* rolled(room)
				const turn = turnOf(room, "A")

				// Seat A holds ordinary actions after its roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")

				const context = Option.getOrThrow(
					Array.findFirst(turn.proposals, proposal => proposal.to === "B"),
				)

				room = yield* play(room, "A", {
					kind: "propose-trade",
					...context,
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const offered = room
				const declined = yield* alarm(room)

				return { offered, declined }
			}),
		).then(({ offered, declined }) => {
			expect(clockOf(offered).side).toEqual(Option.none())
			expect(publicClocks({ room: offered, now: 0 })).toEqual([
				{ decision: "trade", seats: ["B"], timer: { kind: "bot" } },
				{
					decision: "turn",
					seats: ["A"],
					timer: { kind: "running", deadline: 60_000, left: 60_000 },
				},
			])
			expect(declined.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "stand", accepted: true },
			])
			expect(actionOf(declined.room)).toEqual(
				Option.some({ seat: "B", kind: "close-trade", auto: true }),
			)
			expect(sideOf(declined.room)).toEqual(Option.none())
			expect(mainTimer(declined.room)).toEqual({ kind: "running", deadline: 60_000 })
		}))

	it("declines a second offer to an absent seat one pace after that offer arrives, not after the first", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* away(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }), ["B"])
				room = yield* rolled(room)

				const offer = (current: RoomState) => {
					const turn = turnOf(current, "A")

					// Seat A holds ordinary actions after its roll.
					if (turn.kind !== "actions") throw new Error("Expected actions")

					const context = Option.getOrThrow(
						Array.findFirst(turn.proposals, proposal => proposal.to === "B"),
					)

					return play(current, "A", {
						kind: "propose-trade",
						...context,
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

			// The second offer waits a whole pace from its own arrival.
			expect(clockOf(second).standIn).toEqual(Option.some(rules.pace - 50 + rules.pace))
			expect(after).toBe(rules.pace - 50 + rules.pace)
			expect(declined.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "stand", accepted: true },
			])
		}))

	it("lets a rejoining seat take its turn back between two bot moves with a fresh turn clock", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = (yield* alarm(room)).room
				const playing = room
				yield* at(60_200)
				const back = yield* admit({ room: room, seat: "A", join: true })
				room = back.room
				const own = yield* play(room, "A", maritime(room))
				const unchanged = yield* admit({ room: own, seat: "B", join: true })

				return { playing, back, own, unchanged }
			}),
		).then(({ playing, back, own, unchanged }) => {
			expect(clockOf(playing).bot).toEqual(
				Option.some({
					key: { decision: "turn", seat: "A", mark: 0 },
					next: Option.some(60_500),
					cards: false,
					asked: [],
				}),
			)

			// No bot move was due yet; the bot stops, and the turn runs a fresh 60 s from the rejoin.
			expect(back.moves).toEqual([])
			expect(absentOf(back.room)).toEqual([])
			expect(clockOf(back.room).bot).toEqual(Option.none())
			expect(mainTimer(back.room)).toEqual({ kind: "running", deadline: 60_200 + rules.turn })
			expect(dueOf(clockOf(back.room))).toEqual(
				Option.some({ at: 60_200 + rules.turn, which: "main" }),
			)
			expect(socketFate({ room: back.room, ...hashOfSeat("A") })).toBe("view")

			// The player's own move is accepted and earns time as usual.
			expect(actionOf(own)).toEqual(Option.some({ seat: "A", kind: "maritime", auto: false }))
			expect(mainTimer(own)).toEqual({ kind: "running", deadline: 60_200 + rules.turn + 15_000 })

			// A seat that was not absent joins again without changing the room.
			expect(unchanged.room).toBe(own)
		}))

	it("makes a move already due before a rejoin, then hands the seat back", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				room = (yield* alarm(room)).room
				yield* at(60_600)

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
				room = (yield* alarm(room)).room
				yield* at(60_200)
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
			expect(mainTimer(joined.room)).toEqual({ kind: "running", deadline: 60_200 + rules.turn })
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
				const room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				yield* at(60_200)

				return yield* admit({ room, seat: "A", join: false })
			}),
		).then(reconnected => {
			expect(absentOf(reconnected.room)).toEqual(["A"])
			expect(socketFate({ room: reconnected.room, ...hashOfSeat("A") })).toBe("inactive")
		}))

	it("marks a seat absent when its placement clock runs out and plays its next placement at pace", () =>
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
			expect(Array.getUnsafe(next.times, 0)).toBe(arrived + rules.pace)
			expect(paced(next.times)).toBe(true)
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
		{ kind: "start", id: nextId++ },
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
	it("place at pace with no clock, then the player's own clock runs", () =>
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

			// Seats B, C, C and B place two pieces each, every one a pace after the last.
			expect([...b.times, ...c.times, ...again.times]).toEqual(
				Array.makeBy(8, index => (index + 1) * rules.pace),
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
			expect(mainTimer(again.room)).toEqual({ kind: "running", deadline: 8 * rules.pace + 180_000 })
		}))

	it("roll and play their whole turn at pace as their own moves, and the next player's roll is clocked", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)
				let room: RoomState = yield* playThrough(base, "A")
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
			expect(paced(times)).toBe(true)

			for (const seat of ["B", "C"] as const)
				expect(
					Array.map(
						Array.filter(moves, move => move.seat === seat && /^(roll|end-turn)$/.test(move.kind)),
						move => move.kind,
					),
				).toEqual(["roll", "end-turn"])

			expect(Array.every(moves, move => move.cause === "bot" && move.accepted)).toBe(true)

			// The room does not act for a bot: its moves carry no `auto` mark.
			expect(actions).toEqual(Array.map(moves, ({ seat, kind }) => ({ seat, kind, auto: false })))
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
			expect(paced(played.times)).toBe(true)
		}))

	it("discard a pace into a seven's window that a present player keeps the clock of", () =>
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
				Option.some({ seat: "C", kind: "discard", auto: false }),
			)

			// The player still owes, against the window's own deadline, and nothing else is due.
			expect(sideDeadline(second.room)).toBe(from + 15_000)
			expect(clockOf(second.room).standIn).toEqual(Option.none())
			expect(Option.getOrThrow(sideOf(own)).key.decision).toBe("robber")
			expect(absentOf(own)).toEqual([])
		}))

	it("decline an offer that does not help them a pace after it arrives, as their own move, on the player's turn and on theirs", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)

				let room = yield* rolled(
					rig(base, { A: hand({ lumber: 4 }), B: hand({ lumber: 2, ore: 1 }), C: zero }),
				)

				const offer = (current: RoomState) => {
					const turn = turnOf(current, "A")

					// Seat A may propose on its own turn and on seat B's.
					if (turn.kind !== "actions" && turn.kind !== "proposing")
						throw new Error("Expected a proposal")

					return play(current, "A", {
						kind: "propose-trade",
						...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "B")),
						// One ore of a city's three is worth more to seat B than a third lumber.
						terms: { give: one("lumber"), receive: one("ore") },
					})
				}

				const from = yield* now
				room = yield* offer(room)
				const offered = room
				const declined = yield* alarm(room)
				room = yield* playThrough(declined.room, "A")

				// Seat B has rolled and owes the rest of its turn.
				room = (yield* alarm(room)).room
				room = yield* offer(
					rig(room, { A: hand({ lumber: 1 }), B: hand({ lumber: 2, ore: 1 }), C: zero }),
				)
				const during = room
				const again = yield* alarm(room)

				return { from, offered, declined, during, again }
			}),
		).then(({ from, offered, declined, during, again }) => {
			expect(clockOf(offered).side).toEqual(Option.none())
			expect(dueOf(clockOf(offered))).toEqual(
				Option.some({ at: from + rules.pace, which: "stand" }),
			)
			expect(declined.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "stand", accepted: true },
			])
			expect(actionOf(declined.room)).toEqual(
				Option.some({ seat: "B", kind: "close-trade", auto: false }),
			)

			expect(clockOf(during).side).toEqual(Option.none())
			expect(again.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "bot", accepted: true },
			])
			expect(actionOf(again.room)).toEqual(
				Option.some({ seat: "B", kind: "close-trade", auto: false }),
			)
		}))

	it("are never absent beside a player who is, whose moves stay marked as the room's", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)

				// Seat A's turn clock runs out: the bot plays its seat too.
				const turn = yield* rolled(base)
				const expired = yield* alarm(turn)
				const own = yield* botThrough(expired.room, "A")
				const bots = yield* botThrough(own.room, "B")
				const back = yield* admit({ room: bots.room, seat: "A", join: true })
				const none = yield* admit({ room: back.room, seat: "B", join: true })

				return { expired, own, bots, back, none }
			}),
		).then(({ expired, own, bots, back, none }) => {
			for (const { room } of [expired, own, bots]) expect(absentOf(room)).toEqual(["A"])
			expect(actionOf(own.room)).toEqual(Option.some({ seat: "A", kind: "end-turn", auto: true }))
			expect(actionOf(bots.room)).toEqual(Option.some({ seat: "B", kind: "end-turn", auto: false }))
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

	/** Seat B is a grain short of a city with wool to spare; seats A and C hold grain. */
	const asks = botTurn({ A: hand({ grain: 2 }), B: nearCity, C: hand({ ore: 1, grain: 1 }) })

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
	const answer = (room: RoomState, kind: "accept" | "close") => {
		const turn = turnOf(room, "A")

		// The offer is seat A's to answer.
		if (turn.kind !== "responding") throw new Error("Expected an offer")

		return play(room, "A", kind === "close" ? turn.close : Option.getOrThrow(turn.accept))
	}

	const handOf = (room: RoomState, seat: SeatId) => {
		const view = viewFor({ room, viewer: seat })

		// Every caller is in play.
		if (view.kind !== "playing") throw new Error("Expected a playing view")

		return view.view.own.hand
	}

	/** Seat A's offer to seat B, on either seat's turn. */
	const proposes = (room: RoomState, offered: typeof terms) => {
		const turn = turnOf(room, "A")

		// Seat A may propose on its own turn and on seat B's.
		if (turn.kind !== "actions" && turn.kind !== "proposing") throw new Error("Expected a proposal")

		return play(room, "A", {
			kind: "propose-trade",
			...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "B")),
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

	it("propose a trade to a player on the player's ordinary trade clock, and play on a pace after the player accepts", () =>
		run(
			Effect.gen(function* () {
				const before = yield* asks
				const offered = yield* alarm(before)
				const time = yield* now
				yield* at(time + 3_000)
				const accepted = yield* answer(offered.room, "accept")
				const next = yield* alarm(accepted)

				return { before, offered, time, accepted, next, after: yield* now }
			}),
		).then(({ before, offered, time, accepted, next, after }) => {
			expect(offered.moves).toEqual([
				{ seat: "B", kind: "propose-trade", cause: "bot", accepted: true },
			])
			expect(offerOf(offered.room)).toEqual(Option.some({ from: "B", to: "A", terms }))
			expect(actionOf(offered.room)).toEqual(
				Option.some({ seat: "B", kind: "propose-trade", auto: false }),
			)
			expect(sideDeadline(offered.room)).toBe(time + rules.trade)
			expect(askedOf(before)).toEqual([])
			expect(askedOf(offered.room)).toEqual(["A"])

			expect(handOf(accepted, "A")).toEqual(hand({ grain: 1, wool: 2 }))
			expect(handOf(accepted, "B")).toEqual(hand({ wool: 1, grain: 2, ore: 3 }))
			expect(askedOf(accepted)).toEqual(["A"])
			expect(after).toBe(time + 3_000 + rules.pace)
			// The grain was the last card of its city.
			expect(next.moves).toEqual([{ seat: "B", kind: "build", cause: "bot", accepted: true }])
		}))

	it("ask each seat once a turn, whether the player declines, lets it run out, or counters, and through storage", () =>
		run(
			Effect.gen(function* () {
				const offered = (yield* asking).room
				const time = yield* now
				const turn = turnOf(offered, "A")

				// The offer is seat A's to answer.
				if (turn.kind !== "responding") throw new Error("Expected an offer")

				const ends = {
					declined: answer(offered, "close"),
					expired: Effect.map(alarm(offered), ({ room }) => room),
					countered: play(offered, "A", {
						kind: "counter-trade",
						expected: Option.getOrThrow(turn.counter),
						terms: { give: one("grain"), receive: one("ore") },
					}),
					stored: Effect.gen(function* () {
						const written = yield* writeStored(offered)
						const read = yield* readStored(Option.some(written))

						// A room this code stored always reads.
						if (read.kind !== "ready") throw new Error("Expected a stored room")

						return yield* Effect.flatMap(arm(read.room), room => answer(room, "close"))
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
				// Seat C alone is left to ask.
				expect(offers, name).toBe(1)
				expect(rejected, name).toEqual([])
				expect(Option.map(last, ({ kind }) => kind)).toEqual(Option.some("end-turn"))
				expect(askedOf(room), name).toEqual([])
			}
		}))

	it("may ask the same seat again on their next turn", () =>
		run(
			Effect.gen(function* () {
				const first = (yield* asking).room
				const ended = yield* Effect.flatMap(answer(first, "close"), room => botThrough(room, "B"))
				const round = yield* botThrough(ended.room, "C")
				const own = yield* playThrough(round.room, "A")
				const roll = yield* alarm(own)
				const hands = { A: hand({ grain: 2 }), B: nearCity, C: zero }

				return yield* alarm(rig(roll.room, hands))
			}),
		).then(({ room, moves }) => {
			expect(moves).toMatchObject([{ seat: "B", kind: "propose-trade", accepted: true }])
			expect(Option.map(offerOf(room), ({ to }) => to)).toEqual(Option.some("A"))
			expect(askedOf(room)).toEqual(["A"])
		}))

	it("give another bot's offer an answer a pace after it arrives, with no trade clock", () =>
		run(
			Effect.gen(function* () {
				const offered = yield* Effect.flatMap(
					botTurn({ A: zero, B: nearCity, C: hand({ grain: 2, ore: 3 }) }),
					alarm,
				)

				const time = yield* now

				return { offered, time, answered: yield* alarm(offered.room), after: yield* now }
			}),
		).then(({ offered, time, answered, after }) => {
			expect(Option.map(offerOf(offered.room), ({ to }) => to)).toEqual(Option.some("C"))
			expect(clockOf(offered.room).side).toEqual(Option.none())
			expect(after).toBe(time + rules.pace)
			expect(answered.moves).toMatchObject([{ seat: "C", cause: "stand", accepted: true }])
		}))

	it("accept a player's fair offer a pace after it arrives, on the player's turn and on their own", () =>
		run(
			Effect.gen(function* () {
				const fair = { give: one("grain"), receive: one("wool") }
				const hands = { A: hand({ grain: 2 }), B: nearCity, C: zero }
				const base = yield* placedWith(["A"], 2)

				const offered = yield* Effect.flatMap(rolled(rig(base, hands)), room =>
					proposes(room, fair),
				)

				const from = yield* now
				const off = yield* alarm(offered)
				const offAt = yield* now

				const own = yield* botTurn(hands)
				const start = yield* now
				const on = yield* Effect.flatMap(proposes(own, fair), alarm)

				return { off, waited: offAt - from, on, onWaited: (yield* now) - start }
			}),
		).then(({ off, waited, on, onWaited }) => {
			expect(waited).toBe(rules.pace)
			expect(onWaited).toBe(rules.pace)
			expect(off.moves).toEqual([
				{ seat: "B", kind: "accept-trade", cause: "stand", accepted: true },
			])
			expect(on.moves).toEqual([{ seat: "B", kind: "accept-trade", cause: "bot", accepted: true }])

			for (const { room } of [off, on]) {
				expect(handOf(room, "A")).toEqual(hand({ grain: 1, wool: 1 }))
				expect(handOf(room, "B")).toEqual(hand({ grain: 2, wool: 2, ore: 3 }))
				expect(actionOf(room)).toEqual(
					Option.some({ seat: "B", kind: "accept-trade", auto: false }),
				)
			}
		}))

	it("never trade for a player who is away or out of time", () =>
		run(
			Effect.gen(function* () {
				const hands = { A: nearCity, B: nearCity, C: hand({ grain: 3 }) }
				const base = yield* placed(["A", "B", "C"])

				// Seat B is away when seat C's fair offer reaches it, on seat B's own turn.
				const absent = yield* Effect.flatMap(playThrough(base, "A"), room => away(room, ["B"]))
				const acting = rig((yield* alarm(absent)).room, hands)
				const turn = turnOf(acting, "C")

				// Seat C may offer the active seat a trade.
				if (turn.kind !== "proposing") throw new Error("Expected a proposal")

				const offered = yield* play(acting, "C", {
					kind: "propose-trade",
					...Array.getUnsafe(turn.proposals, 0),
					terms: { give: one("grain"), receive: one("wool") },
				})

				const refused = yield* alarm(offered)
				const rest = yield* botThrough(acting, "B")

				// Seat A's own turn runs out, and the bot plays the rest of it.
				yield* at(0)

				const expired = yield* Effect.flatMap(rolled(base), room =>
					botThrough(rig(room, hands), "A"),
				)

				return { refused, moves: [...rest.moves, ...expired.moves] }
			}),
		).then(({ refused, moves }) => {
			expect(refused.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "bot", accepted: true },
			])
			expect(Array.map(moves, ({ kind }) => kind)).not.toContain("propose-trade")
			expect(Array.every(moves, ({ accepted }) => accepted)).toBe(true)
			expect(moves.length).toBeGreaterThan(1)
		}))

	it("keep an offer open to a player for as long as nobody is connected, with the time it had left", () =>
		run(
			Effect.gen(function* () {
				const offered = (yield* asking).room
				const time = yield* now
				const empty = pause({ room: offered, now: time + 4_000 })
				yield* at(time + 30 * 60_000)
				const idle = yield* catchUp(empty)
				const back = yield* admit({ room: empty, seat: "A", join: false })

				return { empty, idle, back, returned: yield* now }
			}),
		).then(({ empty, idle, back, returned }) => {
			expect(idle.room).toBe(empty)
			expect(offerOf(back.room)).toEqual(Option.some({ from: "B", to: "A", terms }))
			expect(sideDeadline(back.room)).toBe(returned + rules.trade - 4_000)
			expect(askedOf(back.room)).toEqual(["A"])
		}))
})

describe("a bot's seat a player takes", () => {
	const friend = Str.padStart(64, "0")("f1")

	/** A newcomer's claim, which must be granted with no room move due before it. */
	const joins = Effect.fn(function* (room: RoomState) {
		const { caught, outcome } = yield* claim({ room, hash: friend, held: [] })
		expect(caught.moves).toEqual([])

		return Result.getOrThrow(outcome)
	})

	/** A placed game of seat A against two bots, whose seat B a friend then took. */
	const joined = Effect.flatMap(placedWith(["A"], 2), joins)

	/** Hands with nothing a bot would ask for, so it plays its turn without offers. */
	const broke = { A: zero, C: zero }

	const removes = (room: RoomState, seat: SeatId) =>
		human(room, "A", { kind: "remove", id: nextId++, seat })

	/** Seat A rolled a seven against three bots; A, B and C each owe a discard. */
	const window = Effect.fn(function* (hands: Partial<Record<SeatId, typeof zero>>) {
		const base = yield* placedWith(["A"], 3)
		scriptSeven()

		return yield* rolled(rig(base, { B: one("ore"), C: one("ore"), D: one("ore"), ...hands }))
	})

	const nine = { A: hand({ lumber: 9 }), B: hand({ grain: 9 }), C: hand({ wool: 9 }) }

	/** Seat A's offer to seat B, after its roll. */
	const offering = Effect.fn(function* (base: RoomState) {
		const room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))
		const turn = turnOf(room, "A")

		// Seat A holds ordinary actions after its roll.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		return yield* play(room, "A", {
			kind: "propose-trade",
			...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "B")),
			terms: { give: one("lumber"), receive: one("ore") },
		})
	})

	it("owes its discard on a fresh window, while the other bots keep their pace", () =>
		run(
			Effect.gen(function* () {
				const opened = yield* window(nine)
				const from = yield* now
				yield* at(from + 400)
				const { room, seat } = yield* joins(opened)

				// Seat C's bot was due 500 ms into the window, and still is.
				const c = yield* alarm(room)
				const time = yield* now
				const expired = yield* alarm(c.room)

				return { from, seat, room, c, time, expired }
			}),
		).then(({ from, seat, room, c, time, expired }) => {
			expect(seat).toBe("B")
			expect(sideDeadline(room)).toBe(from + 400 + rules.discard)
			expect(time).toBe(from + rules.pace)
			expect(c.moves).toEqual([{ seat: "C", kind: "discard", cause: "stand", accepted: true }])

			// No stand-in is left to move for the player, who has the whole window.
			expect(dueOf(clockOf(c.room))).toEqual(
				Option.some({ at: from + 400 + rules.discard, which: "side" }),
			)
			expect(Array.map(expired.moves, move => [move.seat, move.cause])).toEqual([
				["A", "side"],
				["B", "side"],
			])
		}))

	it("starts the window's clock when only bots owed the discard", () =>
		run(
			Effect.gen(function* () {
				const opened = yield* window({ A: one("ore"), B: hand({ grain: 9 }) })
				yield* at((yield* now) + 100)

				return { opened, joined: yield* joins(opened), time: yield* now }
			}),
		).then(({ opened, joined, time }) => {
			expect(clockOf(opened).side).toEqual(Option.none())
			expect(sideDeadline(joined.room)).toBe(time + rules.discard)
			expect(clockOf(joined.room).standIn).toEqual(Option.none())
			expect(mainTimer(joined.room)).toEqual({ kind: "paused", left: rules.turn })
		}))

	it("owes an offer reply on a fresh trade clock, and the bot answers no more", () =>
		run(
			Effect.gen(function* () {
				const offered = yield* Effect.flatMap(placedWith(["A"], 2), offering)
				yield* at((yield* now) + rules.pace - 1)
				const time = yield* now
				const { room } = yield* joins(offered)
				const expired = yield* alarm(room)

				return { offered, time, room, expired, after: yield* now }
			}),
		).then(({ offered, time, room, expired, after }) => {
			expect(Option.isSome(clockOf(offered).standIn)).toBe(true)
			expect(clockOf(room).standIn).toEqual(Option.none())
			expect(sideDeadline(room)).toBe(time + rules.trade)

			// The turn clock beside the offer runs on as it was.
			expect(mainTimer(room)).toEqual(mainTimer(offered))
			expect(after).toBe(time + rules.trade)
			expect(expired.moves).toEqual([
				{ seat: "A", kind: "close-trade", cause: "side", accepted: true },
			])
		}))

	it("makes the bots' moves already due first, and changes nothing by a refusal", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placedWith(["A"], 2)
				const waiting = yield* playThrough(base, "A")
				yield* at((yield* now) + rules.pace)
				const late = yield* claim({ room: waiting, hash: friend, held: [] })
				const joined = Result.getOrThrow(late.outcome).room

				// Seats A and C are players' now, and seat B's bot is in its turn.
				const refused = yield* claim({ room: joined, hash: hashOf("D"), held: [] })

				return { late, joined, refused }
			}),
		).then(({ late, joined, refused }) => {
			expect(late.caught.moves).toEqual([{ seat: "B", kind: "roll", cause: "bot", accepted: true }])
			expect(overBotsOf(joined)).toEqual(["C"])
			expect(clockOf(joined)).toEqual(clockOf(late.caught.room))
			expect(refused.outcome).toEqual(Result.fail({ kind: "bot-turn" }))
			expect(refused.caught.room).toBe(joined)
		}))

	it("is claimed in a paused room without waking it, and its clock is whole once somebody connects", () =>
		run(
			Effect.gen(function* () {
				const gap = 50 * 60_000
				const left = 3_000

				return yield* Effect.forEach(
					[window(nine), Effect.flatMap(placedWith(["A"], 2), offering)],
					Effect.fn(function* (waiting) {
						const room = yield* waiting
						const opened = yield* now
						yield* at(opened + 100)
						const empty = pause({ room, now: opened + 100 })
						yield* at(opened + gap)
						const { room: joined } = yield* joins(empty)
						const idle = yield* catchUp(joined)
						yield* at(opened + gap + left)
						const back = yield* admit({ room: joined, seat: "B", join: true })
						const time = yield* now

						return { room, empty, joined, idle, back, opened, time }
					}),
					{ concurrency: 1 },
				)
			}),
		).then(rooms => {
			for (const { room, empty, joined, idle, back, opened, time } of rooms) {
				const budget = Option.getOrThrow(sideOf(room)).key.decision

				// The claim neither resumes the game nor restarts the hour before its deletion.
				expect(joined.emptySince).toEqual(empty.emptySince)
				expect(wakeOf({ room: joined, rules })).toEqual(Option.some(opened + 100 + rules.cleanup))
				expect(idle).toEqual({ room: joined, moves: [] })

				expect(back.moves).toEqual([])
				expect(back.room.emptySince).toEqual(Option.none())
				expect(sideDeadline(back.room)).toBe(
					time + (budget === "trade" ? rules.trade : rules.discard),
				)

				const stood = mainTimer(room)
				expect(mainTimer(back.room)).toEqual(
					stood.kind === "paused"
						? stood
						: { kind: "running", deadline: stood.deadline - (opened + 100) + time },
				)
			}
		}))

	it("runs the ordinary clocks for a player who never connects, then goes absent", () =>
		run(
			Effect.gen(function* () {
				const { room } = yield* joined
				const arrived = yield* playThrough(room, "A")
				const time = yield* now
				const roll = yield* alarm(arrived)
				const turn = yield* alarm(roll.room)

				return { arrived, time, roll, turn }
			}),
		).then(({ arrived, time, roll, turn }) => {
			expect(mainTimer(arrived)).toEqual({ kind: "running", deadline: time + rules.roll })
			expect(roll.moves).toEqual([{ seat: "B", kind: "roll", cause: "main", accepted: true }])
			expect(absentOf(roll.room)).toEqual([])
			expect(absentOf(turn.room)).toEqual(["B"])
			expect(overBotsOf(turn.room)).toEqual(["B"])
		}))

	it("is played on by the bot from the middle of the turn its player is removed in", () =>
		run(
			Effect.gen(function* () {
				const { room } = yield* joined
				const toRoll = yield* playThrough(rig(room, { ...broke, B: one("ore") }), "A")
				const turn = turnOf(toRoll, "B")

				// Seat B's turn begins with its roll.
				if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
				scriptSeven()
				const robbing = yield* play(toRoll, "B", turn.roll)
				yield* at((yield* now) + 4_000)
				const time = yield* now

				return yield* Effect.forEach(
					[toRoll, robbing],
					Effect.fn(function* (before) {
						yield* at(time)
						const back = yield* removes(before, "B")

						return { before, back, played: yield* botThrough(back, "B") }
					}),
					{ concurrency: 1 },
				).pipe(Effect.map(each => ({ each, time })))
			}),
		).then(({ each, time }) => {
			expect(Array.map(each, ({ played }) => played.moves[0]?.kind)).toEqual([
				"roll",
				"move-robber",
			])

			for (const { before, back, played } of each) {
				expect(back.version).toBe(before.version)
				expect(clockOf(back).main).toEqual(Option.none())
				expect(clockOf(back).side).toEqual(Option.none())
				expect(absentOf(back)).toEqual([])
				expect(Array.every(played.moves, ({ accepted }) => accepted)).toBe(true)
				expect(paced(played.times)).toBe(true)
				expect(actionOf(played.room)).toEqual(
					Option.some({ seat: "B", kind: "end-turn", auto: false }),
				)
			}

			expect(time).toBeLessThan(Array.getUnsafe(Array.getUnsafe(each, 0).played.times, 0))
		}))

	it("has its discard made by the bot a pace after the removal, on the others' own window", () =>
		run(
			Effect.gen(function* () {
				const opened = yield* window({ ...nine, C: one("ore") })
				const { room } = yield* joins(opened)
				yield* at((yield* now) + 6_000)
				const time = yield* now
				const back = yield* removes(room, "B")

				return { room, time, back, stood: yield* alarm(back), after: yield* now }
			}),
		).then(({ room, time, back, stood, after }) => {
			expect(sideDeadline(back)).toBe(sideDeadline(room))
			expect(after).toBe(time + rules.pace)
			expect(stood.moves).toEqual([{ seat: "B", kind: "discard", cause: "stand", accepted: true }])
			expect(actionOf(stood.room)).toEqual(Option.some({ seat: "B", kind: "discard", auto: false }))
			expect(Option.map(sideOf(stood.room), ({ seats }) => seats)).toEqual(Option.some(["A"]))
		}))

	it("lets an offer its removed player made stand until it is answered or runs out", () =>
		run(
			Effect.gen(function* () {
				const { room } = yield* joined
				const toRoll = yield* playThrough(room, "A")
				const roll = turnOf(toRoll, "B")

				// Seat B's turn begins with its roll.
				if (roll.kind !== "awaiting-roll") throw new Error("Expected a roll")
				const acting = yield* play(toRoll, "B", roll.roll)
				const rich = rig(acting, { A: hand({ ore: 1 }), B: hand({ lumber: 1 }) })
				const turn = turnOf(rich, "B")

				// Seat B holds ordinary actions after its roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")

				const offered = yield* play(rich, "B", {
					kind: "propose-trade",
					...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "A")),
					terms: { give: one("lumber"), receive: one("ore") },
				})

				const back = yield* removes(offered, "B")
				const expired = yield* alarm(back)

				return { offered, back, expired, played: yield* botThrough(expired.room, "B") }
			}),
		).then(({ offered, back, expired, played }) => {
			expect(dueOf(clockOf(back))).toEqual(
				Option.some({ at: sideDeadline(offered), which: "side" }),
			)
			expect(expired.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "side", accepted: true },
			])
			expect(Array.last(played.moves).pipe(Option.map(({ kind }) => kind))).toEqual(
				Option.some("end-turn"),
			)
		}))

	it("is no longer absent once the bot has it back, and its moves are the bot's own", () =>
		run(
			Effect.gen(function* () {
				const { room } = yield* joined
				const rolling = yield* Effect.flatMap(playThrough(room, "A"), alarm)
				const gone = yield* alarm(rig(rolling.room, { ...broke, B: hand({ lumber: 16 }) }))
				const back = yield* removes(gone.room, "B")

				return { gone, back, played: yield* botThrough(back, "B") }
			}),
		).then(({ gone, back, played }) => {
			expect(absentOf(gone.room)).toEqual(["B"])
			expect(absentOf(back)).toEqual([])
			expect(botsOf(back)).toEqual(["B", "C"])
			expect(Array.every(played.moves, ({ seat, accepted }) => seat === "B" && accepted)).toBe(true)
			expect(actionOf(played.room)).toEqual(
				Option.some({ seat: "B", kind: "end-turn", auto: false }),
			)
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
				let room = yield* rolled(base)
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
			expect(result.retryAt).toBe(60_000 + rules.turn)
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
	it("runs 10 s, starts fresh for a counter, does not pause the turn, and cancels the offer", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 2 }), B: hand({ ore: 2 }) }))

				const turn = turnOf(room, "A")

				// Seat A holds ordinary actions after its roll.
				if (turn.kind !== "actions") throw new Error("Expected actions")

				const context = Option.getOrThrow(
					Array.findFirst(turn.proposals, proposal => proposal.to === "B"),
				)

				room = yield* play(room, "A", {
					kind: "propose-trade",
					...context,
					terms: { give: one("lumber"), receive: one("ore") },
				})
				const offered = room

				yield* at(5_000)
				const response = turnOf(room, "B")

				// Seat B answers the offer.
				if (response.kind !== "responding") throw new Error("Expected a response")

				room = yield* play(room, "B", {
					kind: "counter-trade",
					expected: Option.getOrThrow(response.counter),
					terms: { give: one("ore"), receive: hand({ lumber: 2 }) },
				})
				const countered = room
				const expired = yield* alarm(room)

				return { offered, countered, expired }
			}),
		).then(result => {
			const { offered, countered, expired } = result

			// Seat A's proposal earned no time; the offer runs beside the turn clock.
			expect(mainTimer(offered)).toEqual({ kind: "running", deadline: 60_000 })
			expect(sideDeadline(offered)).toBe(10_000)
			expect(publicClocks({ room: offered, now: 0 })[0]).toEqual({
				decision: "trade",
				seats: ["B"],
				timer: { kind: "running", deadline: 10_000, left: 10_000 },
			})
			expect(dueOf(clockOf(offered))).toEqual(Option.some({ at: 10_000, which: "side" }))

			// The counter is a new offer with a fresh clock, now owed by seat A.
			expect(sideDeadline(countered)).toBe(15_000)
			expect(publicClocks({ room: countered, now: 5_000 })[0]?.seats).toEqual(["A"])
			expect(mainTimer(countered)).toEqual({ kind: "running", deadline: 60_000 })

			// The offer is cancelled by the room, not answered by the bot.
			expect(expired.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "side", accepted: true },
			])
			expect(actionOf(expired.room)).toEqual(
				Option.some({ seat: "B", kind: "close-trade", auto: true }),
			)
			expect(sideOf(expired.room)).toEqual(Option.none())
			expect(mainTimer(expired.room)).toEqual({ kind: "running", deadline: 60_000 })
			expect(absentOf(expired.room)).toEqual([])
			expect(dueOf(clockOf(expired.room))).toEqual(Option.some({ at: 60_000, which: "main" }))
		}))

	it("cancels an open offer when the turn runs out, then the bot plays out the turn", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { B: hand({ ore: 2 }) }))
				yield* at(55_000)
				const turn = turnOf(room, "B")

				// Seat B may offer the active seat a trade.
				if (turn.kind !== "proposing") throw new Error("Expected a proposal")

				room = yield* play(room, "B", {
					kind: "propose-trade",
					...Array.getUnsafe(turn.proposals, 0),
					terms: { give: one("ore"), receive: one("lumber") },
				})
				const offered = room
				const expired = yield* alarm(room)
				const played = yield* alarm(expired.room)

				return { offered, expired, played }
			}),
		).then(({ offered, expired, played }) => {
			// The turn clock runs out at 60 s, before the offer's 65 s.
			expect(dueOf(clockOf(offered))).toEqual(Option.some({ at: 60_000, which: "main" }))
			expect(expired.moves).toEqual([
				{ seat: "B", kind: "close-trade", cause: "main", accepted: true },
			])
			expect(clockOf(expired.room).bot).toEqual(
				Option.some({
					key: { decision: "turn", seat: "A", mark: 0 },
					next: Option.some(60_500),
					cards: false,
					asked: [],
				}),
			)
			expect(played.moves).toMatchObject([{ seat: "A", cause: "bot", accepted: true }])

			// Only the turn clock marks a seat absent: seat A, not seat B whose offer was cancelled.
			expect(absentOf(expired.room)).toEqual(["A"])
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
			...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "B")),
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
				Effect.flatMap(alarm),
				Effect.map(({ room }) => room),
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
						const due = yield* catchUp(back.room)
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
				const expired = yield* alarm(turn)
				const since = yield* now
				const empty = pause({ room: expired.room, now: since })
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
				deadline: since + gap + rules.turn,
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
					...Option.getOrThrow(Array.findFirst(turn.proposals, ({ to }) => to === "B")),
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
			}),
		).toEqual(Option.some({ at: 5_000, which: "main" }))
		expect(
			dueOf({
				main: Option.some({ key, timer: { kind: "paused", left: 1_000 } }),
				side: Option.some(side),
				bot: Option.none(),
				standIn: Option.none(),
			}),
		).toEqual(Option.some({ at: 5_000, which: "side" }))
		expect(
			dueOf({
				main: Option.none(),
				side: Option.some(side),
				bot: Option.some({ key, next: Option.some(4_000), cards: true, asked: [] }),
				standIn: Option.none(),
			}),
		).toEqual(Option.some({ at: 4_000, which: "bot" }))
		expect(
			dueOf({
				main: Option.none(),
				side: Option.none(),
				bot: Option.some({ key, next: Option.none(), cards: true, asked: [] }),
				standIn: Option.none(),
			}),
		).toEqual(Option.none())
		expect(
			dueOf({
				main: Option.some({ key, timer: { kind: "running", deadline: 5_000 } }),
				side: Option.none(),
				bot: Option.none(),
				standIn: Option.some(4_500),
			}),
		).toEqual(Option.some({ at: 4_500, which: "stand" }))
	})
})
