import type { SeatId } from "@settle/game-engine"
import type { LobbyView, PlacingView, PlayingView, RoomView } from "@settle/protocol"
import { decide, type BotAttempt, type BotView } from "@settle/bots"
import { createBaseBoard } from "@settle/game-model"
import { Array, Effect, Layer, Option, Random, Record, Result, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { claimSeat, createRoom, Entropy, type RoomState, settle, step, viewFor } from "./room-state"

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
