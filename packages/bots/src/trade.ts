import type { ProposalContext, ProposeTradeAttempt, SeatId, TradeTerms } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, pipe } from "effect"
import { best, pips, resourceOf } from "./board"
import {
	type Context,
	deficit,
	type Goal,
	goalCost,
	type Hand,
	minus,
	nearestGoal,
	plus,
	publicSeat,
	total,
} from "./goal"
import { Weights } from "./weights"

const none: Hand = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

/**
 * What a hand is worth to the bot in its present position: every card counts a
 * little, every card its nearest goal still lacks counts heavily against it,
 * and every card a later goal lacks a little. The bot only agrees to a trade
 * that raises this, so no run of trades can leave it worse off by its own
 * measure.
 */
export const worth =
	(context: Pick<Context, "goals">) =>
	(hand: Hand): number =>
		Weights.tradeCard * total(hand) -
		Option.match(nearestGoal({ hand, goals: context.goals }), {
			onNone: () => 0,
			onSome: goal => Weights.tradeMissing * deficit(goalCost[goal])(hand),
		}) -
		Weights.tradeLater *
			Array.reduce(context.goals, 0, (sum, goal) => sum + deficit(goalCost[goal])(hand))

/**
 * Whether the bot takes a trade with `partner` in which it gives `give` and
 * receives `receive`. The bot's own offers pass the same test.
 */
export const agrees = ({
	context,
	partner,
	give,
	receive,
}: {
	readonly context: Context
	readonly partner: SeatId
	readonly give: Hand
	readonly receive: Hand
}): boolean => {
	const { hand } = context
	const value = worth(context)

	return (
		value(pipe(hand, minus(give), plus(receive))) > value(hand) &&
		total(give) - total(receive) <= Weights.tradeOverpay &&
		Option.exists(publicSeat(partner)(context), seat => seat.points < Weights.tradePointsLimit)
	)
}

/** Dice outcomes out of 36 that bring `seat` each resource, a city's twice. Public. */
const production = (context: Context, seat: SeatId) => (resource: Resource) =>
	Array.reduce(context.score.occupancy.buildings, 0, (sum, building) =>
		building.seat === seat
			? sum +
				(building.kind === "city" ? 2 : 1) *
					Array.reduce(context.score.hexesAt(building.vertex), 0, (here, hex) =>
						Option.contains(resourceOf(hex.face), resource) ? here + pips(hex.face) : here,
					)
			: sum,
	)

/**
 * The offer the bot makes, if any: one card its goal lacks, for two spare cards
 * where its bank rate is worse, or for one. Spare cards are the ones the goal
 * does not need. It offers only near its goal, and asks a seat only when that
 * seat holds a card and its buildings produce the one it wants. It prefers the
 * likeliest to have that card and the least likely to have the one it offers.
 */
export const chooseOffer = ({
	context,
	goal,
	proposals,
	rates,
}: {
	readonly context: Context
	readonly goal: Option.Option<Goal>
	readonly proposals: ReadonlyArray<ProposalContext>
	readonly rates: Readonly<Record<Resource, number>>
}): Option.Option<ProposeTradeAttempt> => {
	if (Option.isNone(goal)) return Option.none()
	const { hand } = context
	const cost = goalCost[goal.value]

	if (deficit(cost)(hand) > Weights.offerShortfall) return Option.none()
	const spare = (resource: Resource) => hand[resource] - cost[resource]
	const wanted = Array.filter(Resource.literals, resource => spare(resource) < 0)

	const gives = Array.flatMap(Resource.literals, resource =>
		Array.map(
			Array.filter(
				[1, 2],
				count => spare(resource) >= count && (count === 1 || count < rates[resource]),
			),
			count => ({ resource, count }),
		),
	)

	const offers = Array.flatMap(proposals, ({ expected, to }) => {
		const produces = production(context, to)

		const asked = Option.exists(publicSeat(to)(context), seat => seat.handCount >= 1)
			? Array.filter(wanted, resource => produces(resource) > 0)
			: []

		return Array.flatMap(asked, receive =>
			Array.map(gives, ({ resource, count }) => ({
				attempt: {
					kind: "propose-trade" as const,
					expected,
					to,
					terms: {
						give: { ...none, [resource]: count },
						receive: { ...none, [receive]: 1 },
					} satisfies TradeTerms,
				},
				score:
					produces(receive) -
					Weights.offerProduced * produces(resource) +
					Weights.offerSpare * spare(resource) +
					(count === 1 ? 0 : Weights.offerTwo),
			})),
		)
	})

	return Option.map(
		best(
			Array.filter(offers, ({ attempt: { to, terms } }) =>
				agrees({ context, partner: to, give: terms.give, receive: terms.receive }),
			),
			({ score }) => score,
		),
		({ attempt }) => attempt,
	)
}
