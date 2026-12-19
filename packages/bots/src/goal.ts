import type { PlayingBotView } from "./view"
import {
	type BuildAttempt,
	BuildingCosts,
	DevelopmentCost,
	type PlayerView,
	type SeatId,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Match, Option, Record } from "effect"
import { best, scoring } from "./board"

/** Cards by resource. */
export type Hand = Readonly<Record<Resource, number>>

export type BuildKind = BuildAttempt["target"]["kind"]

/** What the bot saves for. A development card is the fallback. */
export type Goal = BuildKind | "development"

export const goalCost: Readonly<Record<Goal, Hand>> = {
	settlement: BuildingCosts.settlement,
	city: BuildingCosts.city,
	road: BuildingCosts.road,
	development: DevelopmentCost,
}

export const total = (hand: Hand) => Array.reduce(Resource.literals, 0, (sum, r) => sum + hand[r])

/** Cards still missing to pay `cost` from a hand. */
export const deficit =
	(cost: Hand) =>
	(hand: Hand): number =>
		Array.reduce(Resource.literals, 0, (sum, r) => sum + Math.max(0, cost[r] - hand[r]))

export const covers =
	(cost: Hand) =>
	(hand: Hand): boolean =>
		deficit(cost)(hand) === 0

/** A hand after paying `cost`. */
export const minus =
	(cost: Hand) =>
	(hand: Hand): Hand =>
		Record.map(hand, (count, r) => count - cost[r])

/** A hand after receiving `cards`. */
export const plus =
	(cards: Hand) =>
	(hand: Hand): Hand =>
		Record.map(hand, (count, r) => count + cards[r])

/** Everything a turn decision reads, computed once from the bot's own view. */
export type Context = {
	readonly view: PlayerView
	readonly score: ReturnType<typeof scoring>
	readonly hand: Hand
	readonly supply: PlayerView["seats"][number]["supply"]
	/** What the board and the bot's supply leave it to work toward, on any seat's turn. */
	readonly goals: ReadonlyArray<Goal>
}

export const contextOf = (bot: PlayingBotView): Context => {
	const { view } = bot

	const score = scoring({
		board: bot.board,
		seat: bot.viewer,
		occupancy: { buildings: view.buildings, roads: view.roads },
	})

	// A playing view always lists its viewer; an empty supply only makes the bot more cautious.
	const supply = Option.match(
		Array.findFirst(view.seats, seat => seat.id === bot.viewer),
		{ onNone: () => ({ settlements: 0, roads: 0, cities: 0 }), onSome: seat => seat.supply },
	)

	return { view, score, supply, hand: view.own.hand, goals: goalsOf({ view, score, supply }) }
}

export const ownBuildings = ({ score }: Pick<Context, "score">) =>
	Array.filter(score.occupancy.buildings, building => building.seat === score.seat)

export const publicSeat = (seat: SeatId) => (context: Pick<Context, "view">) =>
	Array.findFirst(context.view.seats, entry => entry.id === seat)

/**
 * The goals open to the seat, read from its view alone, so they are the same on
 * its own turn and while it answers an offer: a settlement when its roads
 * reach an open spot, a city when it has a settlement to upgrade, a road when
 * no spot is reachable yet but a road would lead to one, and a development
 * card while the deck lasts.
 */
const goalsOf = ({
	view,
	score,
	supply,
}: Pick<Context, "view" | "score" | "supply">): ReadonlyArray<Goal> =>
	Array.filter(["settlement", "city", "road", "development"] as const, goal =>
		Match.value(goal).pipe(
			Match.when("settlement", () => supply.settlements > 0 && score.reachableSpots.length > 0),
			Match.when(
				"city",
				() =>
					supply.cities > 0 &&
					Array.some(ownBuildings({ score }), building => building.kind === "settlement"),
			),
			Match.when(
				"road",
				() =>
					supply.roads > 0 &&
					supply.settlements > 0 &&
					score.reachableSpots.length === 0 &&
					Array.some(score.frontierEdges, edge => score.roadValue(edge) > 0),
			),
			Match.when("development", () => view.deck > 0),
			Match.exhaustive,
		),
	)

/**
 * The one of `goals` fewest cards away from `hand`; ties prefer a settlement,
 * then a city, then a road. A development card only when it is the one left.
 */
export const nearestGoal = ({
	hand,
	goals,
}: {
	readonly hand: Hand
	readonly goals: ReadonlyArray<Goal>
}): Option.Option<Goal> => {
	const builds = Array.filter(goals, goal => goal !== "development")

	return best(
		Array.isReadonlyArrayNonEmpty(builds) ? builds : goals,
		goal => -deficit(goalCost[goal])(hand),
	)
}
