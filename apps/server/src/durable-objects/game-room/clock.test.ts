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
import { Array, Clock, Effect, Layer, Option, Result, Schema, String as Str } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import {
	clockChanged,
	clockOf,
	defaultClockRules,
	dueOf,
	idleClock,
	mainOf,
	publicClocks,
	RoomClocks,
	scaledClockRules,
	sideOf,
	withClock,
} from "./clock"
import {
	claimSeat,
	createRoom,
	Entropy,
	Playing,
	readStored,
	type RoomState,
	viewFor,
} from "./room-state"
import { arm, Bot, catchUp, handle, heuristicBot } from "./timeouts"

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

/** What the bot would do for `seat`, used to make a seat's own legal move quickly. */
const choice = Effect.fn(function* (room: RoomState, seat: SeatId) {
	const attempt = yield* decide(viewFor({ room, viewer: seat }))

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
		expect(short).toMatchObject({ roll: 1_000, turn: 6_000, pace: 50, discard: 1_500 })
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
					next: Option.some(180_500),
				}),
			)

			expect(second.moves).toEqual([
				{ seat: "A", kind: "place-road", cause: "bot", accepted: true },
			])
			expect(after).toBe(180_500)

			// Seat B's placement turn has its own full clock.
			expect(clockOf(second.room).bot).toEqual(Option.none())
			expect(mainTimer(second.room)).toEqual({ kind: "running", deadline: 180_500 + 180_000 })
		}))

	it("gives the last seat's second placement turn a fresh clock after the bot played its first", () =>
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

				return { moves: [...first.moves, ...second.moves], room: second.room }
			}),
		).then(({ moves, room }) => {
			expect(moves).toEqual([
				{ seat: "C", kind: "place-settlement", cause: "bot", accepted: true },
				{ seat: "C", kind: "place-road", cause: "bot", accepted: true },
			])
			expect(Option.getOrThrow(mainOf(room))).toEqual({ decision: "placement", seat: "C", mark: 3 })
			expect(clockOf(room).bot).toEqual(Option.none())
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: 180_500 + 180_000 })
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

			// The turn after the roll starts its own 60 s.
			expect(Option.getOrThrow(mainOf(expired.room)).decision).toBe("turn")
			expect(mainTimer(expired.room)).toEqual({ kind: "running", deadline: 70_000 })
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

	it("hands an expired turn to the bot, which moves half a second apart, and a seat's move in between is applied", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				let room = yield* rolled(rig(base, { A: hand({ lumber: 16 }) }))
				const times: number[] = []
				const moves = []
				const first = yield* alarm(room)
				room = first.room
				moves.push(...first.moves)
				const time = yield* now
				times.push(time)

				// Seat A's player acts between two bot moves; the bot then waits a whole pace again.
				const firstMove = yield* now
				yield* at(firstMove + 200)
				room = yield* play(room, "A", maritime(room))
				const afterHuman = clockOf(room).bot

				while (Option.isSome(clockOf(room).bot)) {
					const next = yield* alarm(room)
					room = next.room
					moves.push(...next.moves)
					const time = yield* now
					times.push(time)
				}

				return { room, moves, times, afterHuman }
			}),
		).then(result => {
			expect(Array.getUnsafe(result.times, 0)).toBe(60_000)
			expect(result.afterHuman).toEqual(
				Option.some({
					key: { decision: "turn", seat: "A", mark: 0 },
					next: Option.some(60_200 + 500),
				}),
			)
			expect(Array.getUnsafe(result.times, 1)).toBe(60_700)

			// Every later bot move is exactly one pace after the one before.
			for (const [index, time] of result.times.entries())
				if (index > 1) expect(time - Array.getUnsafe(result.times, index - 1)).toBe(rules.pace)

			expect(Array.every(result.moves, move => move.seat === "A" && move.accepted)).toBe(true)
			expect(Array.every(result.moves, move => move.cause === "bot")).toBe(true)
			expect(Array.last(result.moves).pipe(Option.map(move => move.kind))).toEqual(
				Option.some("end-turn"),
			)

			// The next seat's roll gets its normal clock.
			expect(Option.getOrThrow(mainOf(result.room))).toEqual({
				decision: "roll",
				seat: "B",
				mark: 0,
			})
			expect(mainTimer(result.room)).toEqual({
				kind: "running",
				deadline: Option.getOrThrow(Array.last(result.times)) + 10_000,
			})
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

			// The turn clock resumes with all 60 s it held when the seven paused it.
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: end + 60_000 })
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
				Option.some({ key: { decision: "turn", seat: "A", mark: 0 }, next: Option.some(60_500) }),
			)
			expect(played.moves).toMatchObject([{ seat: "A", cause: "bot", accepted: true }])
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

			// The last free road ends the sub-decision; a forced free road earns no time.
			expect(sideOf(room)).toEqual(Option.none())
			expect(mainTimer(room)).toEqual({ kind: "running", deadline: 14_000 + 73_000 })
		}))
})

/** A playing room as layout 3 stored it: no clocks, and no `auto` flag on its last action. */
const { clock: _clock, action: _action, ...layoutThreeFields } = Playing.fields

const encodeLayoutThree = Schema.encodeSync(
	Schema.fromJsonString(
		Schema.toCodecJson(
			Schema.Struct({
				schema: Schema.Literal(3),
				room: Schema.Struct({
					...layoutThreeFields,
					action: Schema.Option(
						Schema.Struct({ seat: LastAction.fields.seat, kind: LastAction.fields.kind }),
					),
				}),
			}),
		),
	),
)

describe("stored rooms", () => {
	it("give a room stored before clocks fresh clocks when it loads, and rearming changes nothing", () =>
		run(
			Effect.gen(function* () {
				const base = yield* placed(["A", "B", "C"])
				const live = yield* rolled(base)

				// The fixture is a playing room.
				if (live.kind !== "playing") throw new Error("Expected a playing room")
				const text = encodeLayoutThree({ schema: 3, room: live })
				expect(text).not.toContain('"clock"')
				const read = yield* readStored(Option.some(text))

				// A layout 3 record reads.
				if (read.kind !== "ready") throw new Error("Expected a stored room")
				yield* at(42_000)
				const armed = yield* arm(read.room)

				return { live, upgraded: read.room, armed, again: yield* arm(armed) }
			}),
		).then(({ live, upgraded, armed, again }) => {
			expect(clockOf(upgraded)).toEqual(idleClock)
			expect(actionOf(upgraded)).toEqual(Option.some({ seat: "A", kind: "roll", auto: false }))
			expect(withClock({ room: upgraded, clock: clockOf(live) })).toEqual(live)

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
			}),
		).toEqual(Option.some({ at: 5_000, which: "main" }))
		expect(
			dueOf({
				main: Option.some({ key, timer: { kind: "paused", left: 1_000 } }),
				side: Option.some(side),
				bot: Option.none(),
			}),
		).toEqual(Option.some({ at: 5_000, which: "side" }))
		expect(
			dueOf({
				main: Option.none(),
				side: Option.some(side),
				bot: Option.some({ key, next: Option.some(4_000) }),
			}),
		).toEqual(Option.some({ at: 4_000, which: "bot" }))
		expect(
			dueOf({
				main: Option.none(),
				side: Option.none(),
				bot: Option.some({ key, next: Option.none() }),
			}),
		).toEqual(Option.none())
	})
})
