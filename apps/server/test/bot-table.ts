import type { Game, SeatId, TradeTerms } from "@settle/game-engine"
import { type BotAttempt, type BotView, decide } from "@settle/bots"
import { createBaseBoard, Resource } from "@settle/game-model"
import { standardColors, standardSettings } from "@settle/protocol"
import { Array, Effect, Layer, Option, Random, Record, Result, String as Str } from "effect"
import { TestClock } from "effect/testing"
import { guest } from "../src/auth/profile"
import {
	clockOf,
	defaultClockRules,
	dueOf,
	RoomClocks,
} from "../src/durable-objects/game-room/clock"
import { createRoom, Entropy, type RoomState } from "../src/durable-objects/game-room/room-state"
import { Bot, catchUp, handle, kindOf } from "../src/durable-objects/game-room/timeouts"

/**
 * Whole games of bots the host chose, moved only by the room's own alarms, in
 * which each seat may play by different rules. Everything the bots do goes
 * through the room as it does in play, so one seat's policy can be measured
 * against another's.
 */

/** How a seat decides, from its own view as the room narrows it. */
export type Policy = (view: BotView) => Effect.Effect<Option.Option<BotAttempt>>

/** The bot as it ships. */
export const trades: Policy = decide

/** The same bot, but it declines every offer and proposes none. */
export const refusesTrades: Policy = view => {
	if (view.kind !== "playing") return decide(view)
	const { turn } = view.view

	const withTurn = (narrowed: typeof turn) =>
		decide({ ...view, view: { ...view.view, turn: narrowed } })

	return turn.kind === "actions"
		? withTurn({ ...turn, proposal: Option.none() })
		: turn.kind === "responding"
			? withTurn({ ...turn, accept: Option.none(), counter: Option.none() })
			: turn.kind === "offering"
				? withTurn({ ...turn, confirmations: [], replace: Option.none() })
				: decide(view)
}

/**
 * Turn bound, counted in rolls: about three times the slowest measured game, so a
 * game that reaches it has stalled rather than run long.
 */
export const maxTurns = 400

/** One open offer a bot made, and whether it was confirmed with a partner. */
type Offer = {
	readonly turn: number
	readonly from: SeatId
	readonly partner: Option.Option<SeatId>
	readonly terms: TradeTerms
	readonly accepted: boolean
}

/** Where a winner's points came from. */
export type Points = {
	readonly settlements: number
	readonly cities: number
	readonly longestRoad: boolean
	readonly largestArmy: boolean
	readonly victoryCards: number
}

export type TableResult = {
	readonly seed: number
	readonly winner: SeatId
	readonly won: Points
	/** Turns a seat ended with more than seven cards, which a seven would halve. */
	readonly endedOverSeven: number
	readonly turns: number
	readonly bankTrades: number
	readonly offers: ReadonlyArray<Offer>
	/** Moves the room refused. Always a defect. */
	readonly rejected: number
}

export const cardsIn = (cards: Readonly<Record<Resource, number>>) =>
	Array.reduce(Resource.literals, 0, (sum, resource) => sum + cards[resource])

const inHands = (room: RoomState, resource: Resource) =>
	room.kind === "playing"
		? Array.reduce(room.game.seats, 0, (sum, { hand }) => sum + hand[resource])
		: 0

/**
 * Every card there is: no seat holds a negative count, the hands together hold
 * at most the 19 of each resource, and 25 development cards exist. The engine
 * derives the bank from the hands.
 */
export const cardsConserved = (room: RoomState): boolean => {
	if (room.kind !== "playing") return true
	const { progress, seats } = room.game

	// A settled game's deck is shuffled.
	if (progress.kind !== "running" && progress.kind !== "finished") return false

	const development = Array.reduce(
		seats,
		progress.remaining.length,
		(sum, { development: { ready, new: fresh, played } }) =>
			sum + ready.length + fresh.length + played.length,
	)

	return (
		development === 25 &&
		Array.every(
			Resource.literals,
			resource =>
				inHands(room, resource) <= 19 && Array.every(seats, ({ hand }) => hand[resource] >= 0),
		)
	)
}

/** What `seat` scores by at the end of a game, its hidden victory cards included. */
const pointsOf = (game: Game, seat: SeatId): Points => {
	const standing = (kind: "settlement" | "city") =>
		Array.filter(game.buildings, building => building.seat === seat && building.kind === kind)
			.length

	const { ready, new: fresh } = Option.getOrThrow(
		Array.findFirst(game.seats, ({ id }) => id === seat),
	).development

	return {
		settlements: standing("settlement"),
		cities: standing("city"),
		longestRoad: Option.contains(game.awards.longestRoad, seat),
		largestArmy: Option.contains(game.awards.largestArmy, seat),
		victoryCards: Array.filter([...ready, ...fresh], card => card === "victory-point").length,
	}
}

/** Server randomness drawn from Effect's seeded `Random`, so every game replays from its seed. */
export const seeded = Layer.succeed(Entropy, {
	below: bound => Random.nextIntBetween(0, bound, { halfOpen: true }),
})

const unwrap = <A, E>(result: Result.Result<A, E>): A => {
	// A rejected step must fail the game.
	if (Result.isFailure(result)) throw new Error("Rejected room step", { cause: result.failure })

	return result.success
}

const roster = ["A", "B", "C", "D"] as const satisfies ReadonlyArray<SeatId>

type PlayTableInput = {
	readonly policies: ReadonlyArray<Policy>
	readonly seed: number
}

/**
 * Plays one game to its winner, seat A by the first of `policies` and so on.
 * Fails when a move is made out of turn, a card appears or is lost, or no seat
 * wins within `maxTurns`.
 */
export const playTable = ({ policies, seed }: PlayTableInput): Effect.Effect<TableResult> => {
	const offers: Array<Offer> = []
	let turns = 0
	let bankTrades = 0
	let endedOverSeven = 0

	const note = (seat: SeatId, view: BotView, attempt: BotAttempt) => {
		if ("placement" in attempt || view.kind !== "playing") return

		if (attempt.kind === "roll") turns++

		if (attempt.kind === "maritime") bankTrades++

		if (attempt.kind === "end-turn" && cardsIn(view.view.own.hand) > 7) endedOverSeven++

		if (attempt.kind === "propose-trade")
			offers.push({
				turn: turns,
				from: seat,
				partner: Option.none(),
				terms: attempt.terms,
				accepted: false,
			})

		if (attempt.kind === "confirm-trade") {
			// Only the last offer can be open, and only its offeror confirms it.
			const open = Option.getOrThrow(Array.last(offers))
			offers.splice(-1, 1, {
				...open,
				partner: Option.some(attempt.partner),
				terms: attempt.terms,
				accepted: true,
			})
		}
	}

	/** What the bots decided in the current alarm. One that takes longer over its move decides it again. */
	let decided: Array<{
		readonly seat: SeatId
		readonly view: BotView
		readonly attempt: BotAttempt
	}> = []

	const table = Layer.succeed(Bot, {
		decide: view => {
			// The room asks about nothing in a lobby.
			if (view.kind === "lobby") return Effect.succeedNone
			const policy = Array.getUnsafe(policies, roster.indexOf(view.viewer))

			return Effect.tap(policy(view), attempt =>
				Effect.sync(() =>
					Option.map(attempt, made => decided.push({ seat: view.viewer, view, attempt: made })),
				),
			)
		},
	})

	return Effect.gen(function* () {
		// A seed always makes a board.
		const board = yield* Effect.orDie(createBaseBoard({ seed }))

		let room = createRoom({
			board,
			colors: standardColors,
			settings: standardSettings,
			hash: Str.repeat(64)("a"),
			sender: guest,
		})

		for (let id = 1; id < policies.length; id++)
			room = unwrap((yield* handle({ room, seat: "A", message: { kind: "add-bot", id } })).outcome)

		// Only a player can start a game; a bot plays the host's seat in it.
		room = { ...room, seats: Array.map(room.seats, ({ seat }) => ({ kind: "bot", seat })) }
		room = unwrap(
			(yield* handle({
				room,
				seat: "A",
				message: { kind: "start", id: 0, settings: standardSettings },
			})).outcome,
		)
		let rejected = 0

		for (;;) {
			const due = dueOf(clockOf(room))

			if (Option.isNone(due)) break
			yield* TestClock.setTime(due.value.at)
			const before = room
			decided = []
			const { room: after, moves } = yield* catchUp(room)

			// A bot may take longer over its move, or sleep until another bot answers its offer.
			// Nothing else waits, for no seat acts by itself.
			if (moves.length === 0) {
				const thinks = (of: RoomState) => Option.exists(clockOf(of).bot, bot => bot.considered)

				const sleeps = Option.exists(clockOf(after).bot, ({ next }) => Option.isNone(next))

				if (!sleeps && (thinks(before) || !thinks(after)))
					return yield* Effect.die(new Error(`Seed ${seed}: the room stalled`))
				room = after
				continue
			}

			for (const { seat, view, attempt } of decided)
				if (Array.some(moves, made => made.seat === seat && made.kind === kindOf(attempt)))
					note(seat, view, attempt)

			rejected += Array.filter(moves, ({ accepted }) => !accepted).length
			const traded = Array.some(moves, ({ kind }) => kind === "confirm-trade")

			if (
				!cardsConserved(after) ||
				(traded &&
					!Array.every(
						Resource.literals,
						resource => inHands(before, resource) === inHands(after, resource),
					))
			)
				return yield* Effect.die(new Error(`Seed ${seed}: cards appeared or were lost`))

			if (turns > maxTurns)
				return yield* Effect.die(new Error(`Seed ${seed}: no winner within ${maxTurns} turns`))
			room = after
		}

		if (room.kind !== "playing" || room.game.progress.kind !== "finished")
			return yield* Effect.die(new Error(`Seed ${seed}: the clocks stopped before a winner`))

		return {
			seed,
			winner: room.game.progress.winner,
			won: pointsOf(room.game, room.game.progress.winner),
			endedOverSeven,
			turns,
			bankTrades,
			offers,
			rejected,
		} satisfies TableResult
	}).pipe(
		Effect.provide([seeded, Layer.succeed(RoomClocks, defaultClockRules), table]),
		Random.withSeed(seed),
		Effect.provide(TestClock.layer()),
	)
}
