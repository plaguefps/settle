import type { Income } from "./income"
import type { PlayingBotView } from "./view"
import {
	BuildingCosts,
	type BuildTarget,
	DevelopmentCost,
	type PlayerTurn,
	type PlayerView,
	type SeatId,
	type TurnAttempt,
} from "@settle/game-engine"
import { Array, Number as Num, Option, pipe } from "effect"
import { armyShare, longestRoad } from "./awards"
import { best, nearBest, type Reading, reading, type Spot } from "./board"
import { type Hand, plus, times, total } from "./hand"
import { roundsTo, speed } from "./income"
import { Weights } from "./weights"

export type Actions = Extract<PlayerTurn, { readonly kind: "actions" }>

/** One thing to buy. */
export type Purchase = BuildTarget | { readonly kind: "development" }

export const costOf = ({ kind }: Pick<Purchase, "kind">): Hand =>
	kind === "development" ? DevelopmentCost : BuildingCosts[kind]

/** The attempt that buys `purchase`, when the engine offers it now. */
export const buying =
	(turn: Actions) =>
	(purchase: Purchase): Option.Option<TurnAttempt> =>
		purchase.kind === "development"
			? turn.buy
			: Array.findFirst(
					turn.builds,
					({ target }) =>
						target.kind === purchase.kind &&
						(target.kind === "road"
							? purchase.kind === "road" && target.edge === purchase.edge
							: purchase.kind !== "road" && target.vertex === purchase.vertex),
				)

/** Something worth saving for. */
export type Plan = {
	/** Everything still to pay, roads on the way included. */
	readonly cost: Hand
	/** How many of those roads there are. */
	readonly roads: number
	/** What it brings, in victory points: its own, and what faster income will bring. */
	readonly value: number
	/** Points it scores the moment it is done. */
	readonly points: number
	/** What to buy first. Any of these is about as good. */
	readonly first: Array.NonEmptyReadonlyArray<Purchase>
}

/** Everything a turn decision reads, computed once from the bot's own view. */
export type Context = {
	readonly view: PlayerView
	readonly board: Reading
	readonly hand: Hand
	readonly income: Income
	/** Points the seat still needs to win, its hidden victory cards counted. */
	readonly need: number
	/** What the board and its supply leave it to work toward, on any seat's turn. */
	readonly plans: ReadonlyArray<Plan>
	/** Up to two cheap plans of each kind that scores, for `winNow` to put together. */
	readonly scoring: ReadonlyArray<Plan>
}

export const publicSeat = (seat: SeatId) => (context: Pick<Context, "view">) =>
	Array.findFirst(context.view.seats, entry => entry.id === seat)

/** Points the seat still needs. A playing view always lists its viewer. */
const pointsToWin = (view: PlayerView): number => {
	const { ready, new: fresh } = view.own.development
	const hidden = Array.filter([...ready, ...fresh], card => card === "victory-point").length

	return Option.match(publicSeat(view.own.id)({ view }), {
		onNone: () => view.rules.pointsToWin,
		onSome: ({ points }) => view.rules.pointsToWin - points - hidden,
	})
}

export const contextOf = (bot: PlayingBotView): Context => {
	const { view, viewer } = bot

	const board = reading({
		board: bot.board,
		seat: viewer,
		seats: view.seats.length,
		occupancy: { buildings: view.buildings, roads: view.roads },
	})

	const base = {
		view,
		board,
		hand: view.own.hand,
		income: board.incomeOf(board.ownBuildings, viewer),
		need: pointsToWin(view),
	}

	return { ...base, ...plansOf(base) }
}

/**
 * The plans open to the seat, read from its view alone, so they are the same on
 * its own turn and while it answers an offer: the best settlement for each
 * number of roads it still takes, a city, Longest Road when a few roads would
 * take it, and a development card while the deck lasts.
 */
const plansOf = ({
	view,
	board,
	need,
}: Pick<Context, "view" | "board" | "need">): Pick<Context, "plans" | "scoring"> => {
	const supply = Option.match(publicSeat(board.seat)({ view }), {
		onNone: () => ({ settlements: 0, roads: 0, cities: 0 }),
		onSome: seat => seat.supply,
	})

	const pace = speed(board.incomeOf(board.ownBuildings, board.seat))

	/** One point, and what the faster income of `buildings` saves on the points still to make. */
	const pointWith = (buildings: PlayerView["buildings"]) =>
		1 +
		Weights.growth *
			Math.max(0, need - 1) *
			(speed(board.incomeOf(buildings, board.seat)) / pace - 1)

	const settling = ({ vertex, path }: Spot): Plan => ({
		points: 1,
		roads: path.length,
		cost: pipe(BuildingCosts.settlement, plus(times(path.length)(BuildingCosts.road))),
		value:
			pointWith([...board.ownBuildings, { vertex, seat: board.seat, kind: "settlement" }]) *
			Weights.roadRisk ** path.length,
		first: [
			Option.match(Array.head(path), {
				onNone: (): Purchase => ({ kind: "settlement", vertex }),
				onSome: (edge): Purchase => ({ kind: "road", edge }),
			}),
		],
	})

	const settlements =
		supply.settlements === 0
			? []
			: Array.map(
					Array.filter(board.spots, ({ path }) => path.length <= supply.roads),
					settling,
				)

	const cities =
		supply.cities === 0
			? []
			: Array.map(
					Array.filter(board.ownBuildings, ({ kind }) => kind === "settlement"),
					({ vertex }): Plan => ({
						points: 1,
						roads: 0,
						cost: BuildingCosts.city,
						value: pointWith(
							Array.map(board.ownBuildings, building =>
								building.vertex === vertex ? { ...building, kind: "city" } : building,
							),
						),
						first: [{ kind: "city", vertex }],
					}),
				)

	const roads = longestRoad({
		view,
		board,
		most: need <= 4 ? Weights.winReach : Weights.awardReach,
	}).pipe(
		Option.flatMap(({ path, value }) =>
			Option.map(Array.head(path), (edge): Plan => ({
				points: 2,
				roads: path.length,
				cost: times(path.length)(BuildingCosts.road),
				value,
				first: [{ kind: "road", edge }],
			})),
		),
		Option.toArray,
	)

	const development: ReadonlyArray<Plan> =
		view.piles.development === 0
			? []
			: [
					{
						points: 0,
						roads: 0,
						cost: DevelopmentCost,
						value: Weights.developmentValue + armyShare(view),
						first: [{ kind: "development" }],
					},
				]

	return {
		plans: [
			...Array.flatMap(Array.range(0, Weights.roadReach), roads =>
				topOf(Array.filter(settlements, plan => plan.roads === roads)),
			),
			...topOf(cities),
			...Array.filter(roads, plan => plan.roads <= Weights.awardReach),
			...development,
		],
		scoring: [
			// Spots come nearest first.
			...Array.take(settlements, 2),
			...Array.take(cities, Math.min(2, supply.cities)),
			...roads,
		],
	}
}

/** The best of `plans` that cost the same, with the first purchases of those about as good. */
const topOf = (plans: ReadonlyArray<Plan>): ReadonlyArray<Plan> => {
	const near = nearBest(plans, { within: Weights.nearEqual, score: ({ value }) => value })
	const first = Array.dedupe(Array.flatMap(near, plan => plan.first))

	return pipe(
		best(plans, ({ value }) => value),
		Option.map(plan => (Array.isReadonlyArrayNonEmpty(first) ? { ...plan, first } : plan)),
		Option.toArray,
	)
}

/** Points a round a plan brings from `hand`: its value over the rounds until it is paid. */
export const rate =
	({ income }: Pick<Context, "income">) =>
	(hand: Hand) =>
	(plan: Plan): number =>
		plan.value / (roundsTo(income)(plan.cost)(hand) + Weights.patience)

/** The plan that brings the most points a round from `hand`; ties keep the earliest. */
export const goalOf =
	(context: Pick<Context, "income" | "plans">) =>
	(hand: Hand): Option.Option<Plan> =>
		best(context.plans, rate(context)(hand))

/**
 * What a hand is worth to the bot in its present position: the points a round
 * its best plan brings from there, a little of what its other plans would, and
 * very little for each card. Every choice among hands goes by this one number.
 */
export const worth =
	(context: Pick<Context, "income" | "plans">) =>
	(hand: Hand): number => {
		const rates = Array.map(context.plans, rate(context)(hand))

		return (
			Math.max(0, ...rates) +
			Weights.laterPlans * Num.sumAll(rates) +
			Weights.spareCard * total(hand)
		)
	}

/**
 * What a hand stands to lose to a seven before the seat's next turn: the chance
 * that someone rolls one, times half the cards. Not rounded, so each card fewer
 * counts for something.
 */
export const exposure =
	({ view }: Pick<Context, "view">) =>
	(hand: Hand): number => {
		const cards = total(hand)

		return cards <= view.rules.cardLimit
			? 0
			: Weights.discarded * (1 - (5 / 6) ** view.seats.length) * (cards / 2)
	}
