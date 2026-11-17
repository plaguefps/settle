import type { SeatId } from "@settle/game-engine"
import { decide, type BotAttempt } from "@settle/bots"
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
 * four seats) ended in 40 to 134 turns, median 71 at three seats and 88 at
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
	readonly rejected: number
	readonly kinds: Readonly<Record<string, number>>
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
		let rejected = 0

		for (let decision = 0; decision < maxDecisions; decision++) {
			if (room.kind === "playing" && room.game.progress.kind === "finished") break

			const owed: Array<{ readonly seat: SeatId; readonly attempt: BotAttempt }> = []

			for (const seat of seats) {
				// The bot sees exactly what the room would send this seat's socket.
				const attempt = yield* decide(viewFor({ room, viewer: seat }))

				if (Option.isSome(attempt)) owed.push({ seat, attempt: attempt.value })
			}

			// Bots never propose trades, so exactly one seat owes a decision at a time.
			expect(owed).toHaveLength(1)
			const { seat, attempt } = Option.getOrThrow(Array.head(owed))
			const stepped = step({ room, seat, message: { kind: "submit", id: decision, attempt } })

			if (Result.isFailure(stepped)) {
				rejected++
				throw new Error(`Seed ${seed}: ${seat} ${kindOf(attempt)} rejected`, {
					cause: stepped.failure,
				})
			}

			kinds[kindOf(attempt)] = (kinds[kindOf(attempt)] ?? 0) + 1

			if (kindOf(attempt) === "roll") turns++

			if (turns > maxTurns) throw new Error(`Seed ${seed}: no winner within ${maxTurns} turns`)
			room = yield* settle(stepped.success)
		}

		if (room.kind !== "playing" || room.game.progress.kind !== "finished")
			throw new Error(`Seed ${seed}: no winner within ${maxDecisions} decisions`)

		return {
			seed,
			seats: seats.length,
			winner: room.game.progress.winner,
			turns,
			decisions: Record.reduce(kinds, 0, (sum, count) => sum + count),
			rejected,
			kinds,
		} satisfies GameStats
	}).pipe(Effect.provide(seeded), Random.withSeed(seed))

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

describe("bot-only games through the room", () => {
	for (const seats of [
		["A", "B", "C"],
		["A", "B", "C", "D"],
	] as const)
		for (const seed of seeds)
			it(`reaches a winner with no rejected attempt (${seats.length} seats, seed ${seed})`, () => {
				const stats = Effect.runSync(playBotGame({ seats, seed }))

				expect(stats.rejected).toBe(0)
				expect(stats.turns).toBeLessThanOrEqual(maxTurns)

				// One line per game for the turn and decision report.
				const kinds = Array.join(
					Array.map(Record.toEntries(stats.kinds), ([kind, count]) => `${kind}=${count}`),
					" ",
				)

				Effect.runSync(
					Effect.logInfo(
						`bot game seats=${stats.seats} seed=${stats.seed} winner=${stats.winner} turns=${stats.turns} decisions=${stats.decisions} rejected=${stats.rejected} ${kinds}`,
					),
				)
			})
})

describe("bot input", () => {
	it("is a seat view, never the authoritative room", () => {
		const board = Effect.runSync(createBaseBoard({ seed: 1 }))
		const room: RoomState = createRoom({ board, hash: hashOf("A") })

		// @ts-expect-error The room record holds seat credentials and, once playing, the whole game.
		const fromRoom = () => decide(room)

		expect(fromRoom).toBeTypeOf("function")
		expect(Effect.runSync(decide(viewFor({ room, viewer: "A" })))).toEqual(Option.none())
	})
})
