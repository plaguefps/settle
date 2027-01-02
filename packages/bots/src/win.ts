import { BuildingCosts, type PlayDevelopmentAttempt, type TurnAttempt } from "@settle/game-engine"
import { type EdgeId, Resource } from "@settle/game-model"
import { Array, Number as Num, Option, pipe } from "effect"
import { knightsToArmy } from "./awards"
import { afterPlay, bankToward } from "./bank"
import { best } from "./board"
import { type Actions, buying, type Context, costOf, type Plan } from "./goal"
import { covers, deficit, type Hand, minus, none, plus, times, total } from "./hand"
import { payable } from "./income"

/** Plans that together win the game this turn, and what they still cost. */
type Run = { readonly plans: ReadonlyArray<Plan>; readonly cost: Hand }

/** Every set of `plans` that scores at least `points` and needs each of its plans to. */
const setsOf = (plans: ReadonlyArray<Plan>, points: number): ReadonlyArray<ReadonlyArray<Plan>> =>
	points <= 0
		? [[]]
		: Array.flatMap(plans, (plan, index) =>
				Array.map(setsOf(Array.drop(plans, index + 1), points - plan.points), rest => [
					plan,
					...rest,
				]),
			)

/** What a set of plans costs when its first `free` roads cost nothing. */
const runOf =
	(free: number) =>
	(plans: ReadonlyArray<Plan>): Run => {
		const roads = Num.sumAll(Array.map(plans, plan => plan.roads))

		return {
			plans,
			cost: pipe(
				Array.reduce(plans, none, (sum, { cost }) => plus(cost)(sum)),
				minus(times(Math.min(free, roads))(BuildingCosts.road)),
			),
		}
	}

type RunBudget = {
	readonly hand: Hand
	readonly free: number
	readonly points: number
}

/**
 * The run that brings the points still needed, from `hand` with the least help
 * from the bank; the cheapest of those. A development card may first bring
 * cards, `free` roads or an award's `points`.
 */
const winningRun = (
	{ view, income, need, scoring }: Context,
	{ hand, free, points }: RunBudget,
): Option.Option<Run> => {
	const pays = ({ cost }: Run) =>
		payable(income)(cost)(hand) &&
		// A hidden bank may turn out to be short; the engine then offers no such trade.
		Option.match(view.bank, {
			onNone: () => true,
			onSome: bank =>
				Array.every(
					Resource.literals,
					resource => cost[resource] - hand[resource] <= bank[resource],
				),
		})

	return best(
		Array.filter(Array.map(setsOf(scoring, need - points), runOf(free)), pays),
		({ cost }) => -100 * deficit(cost)(hand) - total(cost),
	)
}

/** Points that playing one more Knight brings at once: Largest Army's, or none. */
const armyPoints = ({ view }: Context) => (Option.contains(knightsToArmy(view), 1) ? 2 : 0)

/** Whether playing a Knight wins at once, before the roll or after it. */
export const knightWins = (context: Context): boolean => context.need <= armyPoints(context)

const winsAfter =
	(context: Context) =>
	(play: PlayDevelopmentAttempt): boolean =>
		Option.isSome(
			winningRun(context, {
				hand: afterPlay(context)(play),
				free: play.kind === "play-road-building" ? 2 : 0,
				points: play.kind === "play-knight" ? armyPoints(context) : 0,
			}),
		)

type WinNowInput = {
	readonly context: Context
	readonly turn: Actions
}

/**
 * The next move of a run that wins this turn, if there is one: buildings,
 * Longest Road and Largest Army that bring every point still needed, paid from
 * the hand with the bank's help and at most one development card.
 */
export const winNow = ({ context, turn }: WinNowInput): Option.Option<TurnAttempt> => {
	const { hand } = context

	return winningRun(context, { hand, free: 0, points: 0 }).pipe(
		Option.flatMap(({ plans, cost }) =>
			pipe(
				Array.flatMap(plans, ({ first }) => first),
				Array.filter(purchase => covers(costOf(purchase))(hand)),
				Array.map(buying(turn)),
				Array.getSomes,
				Array.head,
				Option.orElse(() => bankToward({ hand, turn, cost })),
			),
		),
		Option.orElse(() => Array.findFirst(turn.plays, winsAfter(context))),
	)
}

/** The free roads that a run which wins this turn starts with. */
export const winningRoads = (context: Context): ReadonlyArray<EdgeId> =>
	winningRun(context, { hand: context.hand, free: 2, points: 0 }).pipe(
		Option.map(({ plans }) =>
			Array.flatMap(plans, ({ first }) =>
				Array.flatMap(first, purchase => (purchase.kind === "road" ? [purchase.edge] : [])),
			),
		),
		Option.getOrElse(() => []),
	)
