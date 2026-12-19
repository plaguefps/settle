import type { SeatId } from "@settle/game-engine"
import type { ClientMessage, LobbyView, PlacingView, PlayingView, RoomView } from "@settle/protocol"
import { decide, type BotAttempt, type BotView } from "@settle/bots"
import { createBaseBoard, Resource } from "@settle/game-model"
import { Array, Effect, Layer, Option, Random, Record, Result, String as Str } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import {
	absentOf,
	botsOf,
	clockOf,
	defaultClockRules,
	dueOf,
	idleClock,
	mainOf,
	overBotsOf,
	playedByBot,
	publicClocks,
	RoomClocks,
	sideOf,
	standInSeats,
} from "./clock"
import { claimSeat, createRoom, Entropy, type RoomState, settle, step, viewFor } from "./room-state"
import { admit, Bot, catchUp, claim, handle, heuristicBot, type RoomMove } from "./timeouts"

/**
 * Whole games where every seat is the heuristic bot, run through the same
 * room functions a `GameRoom` event uses: `step`, then `settle` with seeded
 * server randomness. Each bot only ever receives `viewFor` for its own seat.
 */

/**
 * Turn bound, counted in rolls. A 120-game sweep (seeds 1 to 60 at three and
 * four seats) ended in 40 to 134 turns, median 70 at three seats and 88 at
 * four. 400 is about three times the slowest, so a game that reaches it has
 * stalled rather than run long.
 */
const maxTurns = 400

/** Decisions per turn are bounded by builds, trades, and plays; 60 is far above any observed turn. */
const maxDecisions = maxTurns * 60

const hashOf = (seat: SeatId) => Str.padStart(64, "0")(Str.toLowerCase(seat))

/** Server randomness drawn from Effect's seeded `Random`, so every game replays from its seed. */
const seeded = Layer.succeed(Entropy, {
	below: bound => Random.nextIntBetween(0, bound, { halfOpen: true }),
})

const unwrap = <A, E>(result: Result.Result<A, E>): A => {
	// A rejected room step must fail the suite.
	if (Result.isFailure(result)) throw new Error("Rejected room step", { cause: result.failure })

	return result.success
}

type GameStats = {
	readonly seed: number
	readonly seats: number
	readonly winner: SeatId
	readonly turns: number
	readonly decisions: number
	readonly kinds: Readonly<Record<string, number>>
	/** Sevens where more than one seat owed a discard. */
	readonly sharedDiscards: number
	/** Of those, the ones where a later roster seat discarded before an earlier one. */
	readonly laterFirst: number
	/** Robber moves, every one checked against the mover's own buildings. */
	readonly robberMoves: number
}

const kindOf = (attempt: BotAttempt) => {
	if ("placement" in attempt) return `place-${attempt.placement.kind}`

	return attempt.kind === "build" ? `build-${attempt.target.kind}` : attempt.kind
}

/** Plays one bot-only game to its winner. Fails if a seat's attempt is rejected or the bound is hit. */
const playBotGame = ({
	seats,
	seed,
}: {
	readonly seats: ReadonlyArray<SeatId>
	readonly seed: number
}) =>
	Effect.gen(function* () {
		const board = yield* createBaseBoard({ seed })

		const lobby = Array.reduce(
			seats.slice(1),
			createRoom({ board, hash: hashOf("A") }),
			(room, seat) => unwrap(claimSeat({ room, hash: hashOf(seat), held: [] })).room,
		)

		const started = unwrap(step({ room: lobby, seat: "A", message: { kind: "start", id: 0 } }))
		let room: RoomState = yield* settle(started)
		const kinds: Record<string, number> = {}
		let turns = 0
		let sharedDiscards = 0
		let laterFirst = 0
		let robberMoves = 0
		let decisions = 0

		for (let round = 0; round < maxDecisions; round++) {
			if (room.kind === "playing" && room.game.progress.kind === "finished") break

			const owed: Array<{ readonly seat: SeatId; readonly attempt: BotAttempt }> = []

			for (const seat of seats) {
				// The bot sees exactly what the room would send this seat's socket.
				const attempt = yield* decide(viewFor({ room, viewer: seat }))

				if (Option.isSome(attempt)) owed.push({ seat, attempt: attempt.value })
			}

			// Bots never propose trades, so one seat owes a decision at a time, except after a
			// seven, when every seat holding more than seven cards owes its discard at once.
			expect(owed.length).toBeGreaterThan(0)

			if (owed.length > 1) {
				expect(Array.map(owed, ({ attempt }) => kindOf(attempt))).toEqual(
					Array.map(owed, () => "discard"),
				)
				sharedDiscards++
			}

			// Every owed attempt was decided from views taken before any of them was applied.
			// Submitting them in a seeded random order shows one seat's discard never makes
			// another's stale.
			const order = owed.length > 1 ? yield* Random.shuffle(owed) : owed

			if (Option.exists(Array.head(order), first => first.seat !== Array.getUnsafe(owed, 0).seat))
				laterFirst++

			for (const { seat, attempt } of order) {
				if (
					room.kind === "playing" &&
					!("placement" in attempt) &&
					attempt.kind === "move-robber"
				) {
					const hex = Array.findFirst(room.game.board.hexes, each => each.id === attempt.target.hex)

					const own = Array.filter(
						room.game.buildings,
						building =>
							building.seat === seat &&
							Option.exists(hex, each => each.vertices.includes(building.vertex)),
					)

					// No robber move in the whole game lands on a hex with the mover's own building.
					expect(Option.isSome(hex)).toBe(true)
					expect(own, `Seed ${seed}: ${seat} moved the robber onto its own building`).toEqual([])
					robberMoves++
				}

				const stepped = step({ room, seat, message: { kind: "submit", id: decisions++, attempt } })

				if (Result.isFailure(stepped))
					throw new Error(`Seed ${seed}: ${seat} ${kindOf(attempt)} rejected`, {
						cause: stepped.failure,
					})

				kinds[kindOf(attempt)] = (kinds[kindOf(attempt)] ?? 0) + 1

				if (kindOf(attempt) === "roll") turns++
				room = yield* settle(stepped.success)
			}

			if (turns > maxTurns) throw new Error(`Seed ${seed}: no winner within ${maxTurns} turns`)
		}

		if (room.kind !== "playing" || room.game.progress.kind !== "finished")
			throw new Error(`Seed ${seed}: no winner within ${maxDecisions} decisions`)

		return {
			seed,
			seats: seats.length,
			winner: room.game.progress.winner,
			turns,
			decisions: Record.reduce(kinds, 0, (sum, count) => sum + count),
			kinds,
			sharedDiscards,
			laterFirst,
			robberMoves,
		} satisfies GameStats
	}).pipe(Effect.provide(seeded), Random.withSeed(seed))

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

const rosters = [
	["A", "B", "C"],
	["A", "B", "C", "D"],
] as const

const played = new Map<string, GameStats>()

/** Plays each game once however many tests read it, so any test also runs alone. */
const playedGame = (seats: ReadonlyArray<SeatId>, seed: number) => {
	const stats =
		played.get(`${seats.length}:${seed}`) ?? Effect.runSync(playBotGame({ seats, seed }))

	played.set(`${seats.length}:${seed}`, stats)

	return stats
}

describe("bot-only games through the room", () => {
	for (const seats of rosters)
		for (const seed of seeds)
			it(`reaches a winner with no rejected attempt (${seats.length} seats, seed ${seed})`, () => {
				const stats = playedGame(seats, seed)

				// One line per game for the turn and decision report.
				const kinds = Array.join(
					Array.map(Record.toEntries(stats.kinds), ([kind, count]) => `${kind}=${count}`),
					" ",
				)

				Effect.runSync(
					Effect.logInfo(
						`bot game seats=${stats.seats} seed=${stats.seed} winner=${stats.winner} turns=${stats.turns} decisions=${stats.decisions} sharedDiscards=${stats.sharedDiscards} laterFirst=${stats.laterFirst} robberMoves=${stats.robberMoves} ${kinds}`,
					),
				)
			})

	it("drives shared discard windows in orders where a later roster seat discards first", () => {
		const games = Array.flatMap(rosters, seats => Array.map(seeds, seed => playedGame(seats, seed)))

		expect(Array.reduce(games, 0, (sum, stats) => sum + stats.sharedDiscards)).toBeGreaterThan(0)
		expect(Array.reduce(games, 0, (sum, stats) => sum + stats.laterFirst)).toBeGreaterThan(0)
		expect(Array.reduce(games, 0, (sum, stats) => sum + stats.robberMoves)).toBeGreaterThan(0)
	}, 60_000)
})

/** Two types are the same when each is assignable to the other. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

/**
 * `true` only when every key of a bot view variant, optional ones included, is
 * a key of the view the room sends that seat, with the same type. A field such
 * as `game?: Game` added to `BotView` makes this `false`.
 */
type WithinSeatView<Bot, Sent> = [Exclude<keyof Bot, keyof Sent>] extends [never]
	? Same<
			{ [K in keyof Bot]: K extends keyof Sent ? Same<Bot[K], Sent[K]> : false }[keyof Bot],
			true
		>
	: false

describe("bot input", () => {
	it("reads only fields the room sends that seat's socket, checked on the type level", () => {
		// Each line fails type checking unless the bot's variant is within the sent view.
		const playing: WithinSeatView<
			Extract<BotView, { readonly kind: "playing" }>,
			PlayingView
		> = true

		const placing: WithinSeatView<
			Extract<BotView, { readonly kind: "placing" }>,
			PlacingView
		> = true

		const lobby: WithinSeatView<Extract<BotView, { readonly kind: "lobby" }>, LobbyView> = true
		const kinds: Same<BotView["kind"], RoomView["kind"]> = true

		// The checker itself refuses a variant carrying an extra optional field.
		const widened: WithinSeatView<
			Extract<BotView, { readonly kind: "playing" }> & Partial<{ readonly game: unknown }>,
			PlayingView
		> = false

		expect([playing, placing, lobby, kinds, widened]).toEqual([true, true, true, true, false])
	})

	it("is a seat view, never the authoritative room", () => {
		const board = Effect.runSync(createBaseBoard({ seed: 1 }))
		const room: RoomState = createRoom({ board, hash: hashOf("A") })

		// @ts-expect-error The room record holds seat credentials and, once playing, the whole game.
		const fromRoom = () => decide(room)

		expect(fromRoom).toBeTypeOf("function")
		expect(Effect.runSync(decide(viewFor({ room, viewer: "A" })))).toEqual(Option.none())
	})
})

/**
 * The clock and absence invariants every stored room keeps. Nothing is due
 * in the lobby or after a win. While a decision is owed
 * something is always due, so the room never stalls. No clock runs for a bot
 * seat or an absent one: the bot plays its main decision, a sub-decision only
 * seats the bot answers for owe runs no clock, and a stand-in is due exactly
 * while such a seat owes one outside its playout.
 */
const expectClockInvariants = (room: RoomState) => {
	const clock = clockOf(room)
	const botSeats = playedByBot(room)
	const main = mainOf(room)

	if (Option.isNone(main)) {
		expect(clock).toEqual(idleClock)

		return
	}

	expect(Option.isSome(dueOf(clock))).toBe(true)

	if (botSeats.includes(main.value.seat)) {
		expect(clock.main).toEqual(Option.none())
		expect(Option.map(clock.bot, ({ key }) => key)).toEqual(Option.some(main.value))
	}

	const played = (seat: SeatId) =>
		botSeats.includes(seat) ||
		Option.exists(clock.bot, ({ key }) => key.seat === seat && key.seat === main.value.seat)

	Option.map(sideOf(room), ({ seats }) =>
		expect(Option.isSome(clock.side)).toBe(!Array.every(seats, played)),
	)
	expect(Option.isSome(clock.standIn)).toBe(standInSeats({ room, clock }).length > 0)
}

/**
 * Whole games where no seat ever acts: the host starts the room, and from then
 * on only the room's clocks move it, exactly as the Durable Object's alarm
 * would. Time is `TestClock`, jumped to each deadline in turn. With `rejoins`,
 * an absent seat sometimes joins again between alarms, then idles until its
 * turn clock runs out again.
 */
const playIdleGame = ({
	seats,
	seed,
	rejoins,
}: {
	readonly seats: ReadonlyArray<SeatId>
	readonly seed: number
	readonly rejoins: boolean
}) => {
	/** Every view the bot received, with the seat that owned the attempt it returned. */
	const seen: Array<{ readonly viewer: SeatId; readonly owner: SeatId }> = []

	const spy = Layer.succeed(Bot, {
		decide: view =>
			Effect.map(decide(view), attempt => {
				// The room never asks the bot about a lobby.
				if (view.kind === "lobby") throw new Error("Bot received a lobby")

				// The bot's view holds its own seat's hand and no other.
				expect(view.view.own.id).toBe(view.viewer)

				Option.map(attempt, value =>
					seen.push({
						viewer: view.viewer,
						owner: "placement" in value ? value.seat : value.expected.seat,
					}),
				)

				return attempt
			}),
	})

	return Effect.gen(function* () {
		const board = yield* createBaseBoard({ seed })

		const lobby = Array.reduce(
			seats.slice(1),
			createRoom({ board, hash: hashOf("A") }),
			(room, seat) => unwrap(claimSeat({ room, hash: hashOf(seat), held: [] })).room,
		)

		const { outcome } = yield* handle({
			room: lobby,
			seat: "A",
			message: { kind: "start", id: 0 },
		})

		let room = unwrap(outcome)
		const moves: Array<RoomMove> = []
		let alarms = 0
		const everAbsent = new Set<SeatId>()
		let returned = 0

		for (;;) {
			const due = dueOf(clockOf(room))

			if (Option.isNone(due)) break
			yield* TestClock.setTime(due.value.at)
			const caught = yield* catchUp(room)
			alarms++

			// Every alarm makes at least one move: nothing waits on a seat that will never act.
			expect(caught.moves.length).toBeGreaterThan(0)
			moves.push(...caught.moves)
			room = caught.room
			expectClockInvariants(room)

			for (const seat of absentOf(room)) everAbsent.add(seat)

			const away = absentOf(room)

			if (rejoins && away.length > 0 && (yield* Random.nextIntBetween(0, 3)) === 0) {
				const index = yield* Random.nextIntBetween(0, away.length - 1)
				const seat = Array.getUnsafe(away, index)
				const back = yield* admit({ room, seat, join: true })
				moves.push(...back.moves)
				room = back.room
				expect(absentOf(room)).not.toContain(seat)
				expectClockInvariants(room)
				returned++
			}

			if (alarms > maxDecisions) throw new Error(`Seed ${seed}: no winner within ${alarms} alarms`)
		}

		if (room.kind !== "playing" || room.game.progress.kind !== "finished")
			throw new Error(`Seed ${seed}: the clocks stopped before a winner`)

		return { room, moves, seen, winner: room.game.progress.winner, alarms, everAbsent, returned }
	}).pipe(
		Effect.provide([seeded, Layer.succeed(RoomClocks, defaultClockRules), spy]),
		Random.withSeed(seed),
		Effect.provide(TestClock.layer()),
	)
}

describe("clock-driven games through the room", () => {
	for (const seats of [
		["A", "B", "C"],
		["A", "B", "C", "D"],
	] as const)
		for (const seed of [1, 2, 3])
			it(`reaches a winner with every seat idle and no rejected room move (${seats.length} seats, seed ${seed})`, () =>
				Effect.runPromise(playIdleGame({ seats, seed, rejoins: false })).then(
					({ room, moves, seen, winner, alarms, everAbsent }) => {
						expect(Array.filter(moves, move => !move.accepted)).toEqual([])

						// Every bot decision came from the view of the seat that made it.
						expect(Array.filter(seen, ({ viewer, owner }) => viewer !== owner)).toEqual([])
						expect(seen.length).toBe(
							Array.filter(
								moves,
								move =>
									move.cause === "bot" ||
									move.cause === "stand" ||
									(move.kind !== "roll" && move.kind !== "close-trade"),
							).length,
						)

						// Each seat's first placement clock runs out and marks it absent, so from then on
						// the bot plays everything it owes at pace: its rolls, and its robber within its turn.
						const causes = new Set(Array.map(moves, move => `${move.cause}:${move.kind}`))

						expect(causes).not.toContain("main:roll")

						for (const expected of [
							"bot:place-settlement",
							"bot:place-road",
							"bot:roll",
							"bot:end-turn",
							"bot:move-robber",
						])
							expect(causes, expected).toContain(expected)

						// Every seat went absent, and the game still finished.
						expect([...everAbsent].sort()).toEqual([...seats])

						// No clock runs once the game is won, and every seat is still absent.
						expect(clockOf(room)).toEqual(idleClock)
						expect([...absentOf(room)].sort()).toEqual([...seats])
						expect(publicClocks({ room, now: 0 })).toEqual([])

						Effect.runSync(
							Effect.logInfo(
								`idle game seats=${seats.length} seed=${seed} winner=${winner} alarms=${alarms} moves=${moves.length} discards=${Array.filter(moves, move => move.kind === "discard").length}`,
							),
						)
					},
				))
})

describe("clock-driven games with seats joining again", () => {
	for (const seats of [
		["A", "B", "C"],
		["A", "B", "C", "D"],
	] as const)
		for (const seed of [4, 5])
			it(`keeps the clock invariants and reaches a winner while absent seats join again and idle out (${seats.length} seats, seed ${seed})`, () =>
				Effect.runPromise(playIdleGame({ seats, seed, rejoins: true })).then(
					({ room, moves, seen, returned }) => {
						expect(Array.filter(moves, move => !move.accepted)).toEqual([])
						expect(Array.filter(seen, ({ viewer, owner }) => viewer !== owner)).toEqual([])
						expect(returned).toBeGreaterThan(0)
						expect(clockOf(room)).toEqual(idleClock)
					},
				))
})

/**
 * Whole games of one player and the bots the host added. Seat A's moves are
 * `decide`'s, sent through `handle` as soon as its own view owes one, as its
 * browser would; everything else comes from the room's alarms.
 */
const playSoloGame = ({ bots, seed }: { readonly bots: number; readonly seed: number }) =>
	Effect.gen(function* () {
		const board = yield* createBaseBoard({ seed })
		let room: RoomState = createRoom({ board, hash: hashOf("A") })
		const moves: Array<RoomMove> = []
		let own = 0

		/** Seat A's message, which the room must accept with nothing due before it. */
		const send = Effect.fn(function* (message: ClientMessage) {
			const { caught, outcome } = yield* handle({ room, seat: "A", message })
			expect(caught.moves).toEqual([])

			return unwrap(outcome)
		})

		for (let id = 0; id < bots; id++) room = yield* send({ kind: "add-bot", id })
		room = yield* send({ kind: "start", id: bots })

		for (let round = 0; round < maxDecisions; round++) {
			expectClockInvariants(room)
			expect(absentOf(room)).toEqual([])

			const attempt = yield* decide(viewFor({ room, viewer: "A" }))

			if (Option.isSome(attempt)) {
				room = yield* send({ kind: "submit", id: round, attempt: attempt.value })
				own++
			} else {
				const due = dueOf(clockOf(room))

				if (Option.isNone(due)) break
				yield* TestClock.setTime(due.value.at)
				const caught = yield* catchUp(room)
				moves.push(...caught.moves)
				room = caught.room
			}

			// Nothing here is done for a player, so no move is marked as the room's.
			if (room.kind === "playing")
				expect(Option.exists(room.action, action => action.auto)).toBe(false)
		}

		if (room.kind !== "playing" || room.game.progress.kind !== "finished")
			throw new Error(`Seed ${seed}: no winner`)

		return { room, moves, own, winner: room.game.progress.winner }
	}).pipe(
		Effect.provide([seeded, Layer.succeed(RoomClocks, defaultClockRules), heuristicBot]),
		Random.withSeed(seed),
		Effect.provide(TestClock.layer()),
	)

describe("games of one player against bots", () => {
	for (const bots of [2, 3])
		for (const seed of [11, 12, 13])
			it(`reach a winner with no rejected move (${bots} bots, seed ${seed})`, () =>
				Effect.runPromise(playSoloGame({ bots, seed })).then(({ room, moves, own, winner }) => {
					const seats = (["B", "C", "D"] as const).slice(0, bots)

					expect(Array.filter(moves, move => !move.accepted)).toEqual([])
					expect(own).toBeGreaterThan(0)

					// The room moved every bot seat and never the player's.
					expect([...new Set(Array.map(moves, move => move.seat))].sort()).toEqual(seats)
					expect(Array.every(moves, ({ cause }) => cause === "bot" || cause === "stand")).toBe(true)

					expect(["A", ...seats]).toContain(winner)
					expect(botsOf(room)).toEqual(seats)
					expect(clockOf(room)).toEqual(idleClock)
				}))
})

/** Every card there is: the bank and the hands hold each resource's 19, and 25 development cards exist. */
const expectCardsConserved = (room: RoomState) => {
	const view = viewFor({ room, viewer: "A" })

	if (room.kind !== "playing" || view.kind !== "playing") return
	const { progress, seats } = room.game

	for (const resource of Resource.literals)
		expect(
			Array.reduce(seats, view.view.bank[resource], (sum, { hand }) => sum + hand[resource]),
		).toBe(19)

	// Every caller checks a settled game, whose deck is shuffled.
	if (progress.kind !== "running" && progress.kind !== "finished")
		throw new Error("Expected a settled game")

	expect(
		Array.reduce(
			seats,
			progress.remaining.length,
			(sum, { development: { ready, new: fresh, played } }) =>
				sum + ready.length + fresh.length + played.length,
		),
	).toBe(25)
}

/**
 * Whole games where friends keep taking bots' seats and the host keeps removing
 * them. Seat A plays as soon as it owes a move. A friend does too, or never
 * plays at all, so that their clocks run out and they go absent. Everything
 * else comes from the room's alarms.
 */
const playOpenGame = ({ bots, seed }: { readonly bots: number; readonly seed: number }) =>
	Effect.gen(function* () {
		const board = yield* createBaseBoard({ seed })
		let room: RoomState = createRoom({ board, hash: hashOf("A") })
		const moves: Array<RoomMove> = []
		const idle = new Set<SeatId>()
		const decisions = new Set<string>()
		const counts = { joined: 0, waited: 0, removed: 0, removedAway: 0, own: 0 }

		const often = (bound: number) =>
			Effect.map(Random.nextIntBetween(0, bound, { halfOpen: true }), drawn => drawn === 0)

		/** A seat's message, which the room must accept with nothing due before it. */
		const send = Effect.fn(function* (seat: SeatId, message: ClientMessage) {
			const { caught, outcome } = yield* handle({ room, seat, message })
			expect(caught.moves).toEqual([])

			return unwrap(outcome)
		})

		/** Who plays a seat changed, and nothing about the game did. */
		const changesHands = (next: RoomState) => {
			if (room.kind === "playing" && next.kind === "playing") expect(next.game).toBe(room.game)

			if (room.kind === "placing" && next.kind === "placing") expect(next.setup).toBe(room.setup)
			expect(next.version).toBe(room.version)
			expectClockInvariants(next)
			sideOf(next).pipe(
				Option.map(({ key }) => key.decision),
				Option.orElse(() => Option.map(mainOf(next), ({ decision }) => decision)),
				Option.map(decision => decisions.add(decision)),
			)
			room = next
		}

		for (let id = 0; id < bots; id++) room = yield* send("A", { kind: "add-bot", id })
		room = yield* send("A", { kind: "start", id: bots })

		for (let round = 0; round < maxDecisions; round++) {
			expectClockInvariants(room)
			expectCardsConserved(room)

			if (Option.isNone(mainOf(room))) break

			if (yield* often(12)) {
				const hash = Str.padStart(64, "0")(`f${round.toString(16)}`)
				const { caught, outcome } = yield* claim({ room, hash, held: [] })
				expect(caught.moves).toEqual([])
				const acting = Option.getOrThrow(mainOf(room)).seat
				const free = Array.filter(botsOf(room), seat => seat !== acting)

				if (Result.isFailure(outcome)) {
					expect(free).toEqual([])
					expect(outcome.failure.kind).toBe(botsOf(room).length > 0 ? "bot-turn" : "started")
					counts.waited++
				} else {
					const { seat } = outcome.success
					expect(Option.some(seat)).toEqual(Array.head(free))
					idle.delete(seat)

					if (yield* often(3)) idle.add(seat)
					changesHands(outcome.success.room)
					counts.joined++
				}
			}

			const players = overBotsOf(room)

			if (players.length > 0 && (yield* often(16))) {
				const seat = yield* Random.choice(players).pipe(Effect.orDie)
				const away = absentOf(room).includes(seat)
				const back = yield* send("A", { kind: "remove", id: round, seat })
				changesHands(back)
				expect(botsOf(room)).toContain(seat)
				expect(absentOf(room)).not.toContain(seat)
				counts.removed++

				if (away) counts.removedAway++
			}

			const acting = Array.filter(
				["A" as const, ...overBotsOf(room)],
				seat => !idle.has(seat) && !absentOf(room).includes(seat),
			)

			let acted = false

			for (const seat of acting) {
				const attempt = yield* decide(viewFor({ room, viewer: seat }))

				if (Option.isNone(attempt)) continue
				room = yield* send(seat, { kind: "submit", id: round, attempt: attempt.value })
				acted = true
				counts.own++
			}

			if (acted) continue

			const due = dueOf(clockOf(room))

			if (Option.isNone(due)) break
			yield* TestClock.setTime(due.value.at)
			const caught = yield* catchUp(room)
			expect(caught.moves.length).toBeGreaterThan(0)
			moves.push(...caught.moves)
			room = caught.room
		}

		if (room.kind !== "playing" || room.game.progress.kind !== "finished")
			throw new Error(`Seed ${seed}: no winner`)

		return { moves, counts, decisions, room }
	}).pipe(
		Effect.provide([seeded, Layer.succeed(RoomClocks, defaultClockRules), heuristicBot]),
		Random.withSeed(seed),
		Effect.provide(TestClock.layer()),
	)

describe("games whose bots' seats players take and lose", () => {
	it(
		"reach a winner with no rejected move, every card accounted for, and changes at every kind of decision",
		() =>
			Effect.runPromise(
				Effect.forEach(
					[
						{ bots: 2, seed: 21 },
						{ bots: 2, seed: 22 },
						{ bots: 3, seed: 23 },
						{ bots: 3, seed: 24 },
					],
					playOpenGame,
					{ concurrency: 1 },
				),
			).then(games => {
				const decisions = new Set(Array.flatMap(games, game => [...game.decisions]))

				for (const { moves, counts, room } of games) {
					expect(Array.filter(moves, move => !move.accepted)).toEqual([])
					expect(clockOf(room)).toEqual(idleClock)
					expect(
						Math.min(counts.joined, counts.removed, counts.waited, counts.own),
					).toBeGreaterThan(0)
				}

				expect(Array.some(games, ({ counts }) => counts.removedAway > 0)).toBe(true)

				for (const decision of ["placement", "roll", "turn", "robber", "discard"])
					expect(decisions, decision).toContain(decision)
			}),
		60_000,
	)
})
