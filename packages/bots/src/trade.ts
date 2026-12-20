import type { ProposalContext, ProposeTradeAttempt, SeatId, TradeTerms } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, pipe } from "effect"
import { nearBest } from "./board"
import { type Context, type Plan, publicSeat, worth } from "./goal"
import { deficit, type Hand, minus, none, plus, total } from "./hand"
import { Weights } from "./weights"

/**
 * Whether the bot takes a trade with `partner` in which it gives `give` and
 * receives `receive`. The bot's own offers pass the same test. It agrees only
 * to a trade that raises what its hand is worth, so no run of trades can leave
 * it worse off by its own measure.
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
		total(give) - total(receive) <= Weights.tradeOverpay &&
		Option.exists(publicSeat(partner)(context), seat => seat.points < Weights.tradePointsLimit) &&
		value(pipe(hand, minus(give), plus(receive))) > value(hand)
	)
}

/**
 * The offers about equally good, if any: one card the goal lacks, for two spare
 * cards where the bank rate is worse, or for one. Spare cards are the ones the
 * goal does not need. It offers only near its goal, and asks a seat only when
 * that seat holds a card and its buildings produce the one it wants. It prefers
 * the likeliest to have that card and the least likely to have the one it
 * offers; the choices are the seats about as likely.
 */
export const chooseOffer = ({
	context,
	goal: { cost },
	proposals,
}: {
	readonly context: Context
	readonly goal: Plan
	readonly proposals: ReadonlyArray<ProposalContext>
}): ReadonlyArray<ProposeTradeAttempt> => {
	const { hand, board, income } = context

	if (deficit(cost)(hand) > Weights.offerShortfall) return []
	const spare = (resource: Resource) => hand[resource] - cost[resource]
	const wanted = Array.filter(Resource.literals, resource => spare(resource) < 0)

	const gives = Array.flatMap(Resource.literals, resource =>
		Array.map(
			Array.filter(
				[1, 2],
				count => spare(resource) >= count && (count === 1 || count < income.rates[resource]),
			),
			count => ({ resource, count }),
		),
	)

	const offers = Array.flatMap(proposals, ({ expected, to }) => {
		const { cards: produces } = board.incomeOf(board.occupancy.buildings, to)

		const asked = Option.exists(publicSeat(to)(context), seat => seat.handCount >= 1)
			? Array.filter(wanted, resource => produces[resource] > 0)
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
					produces[receive] -
					Weights.offerProduced * produces[resource] +
					Weights.offerSpare * spare(resource) +
					(count === 1 ? 0 : Weights.offerTwo),
			})),
		)
	})

	return Array.map(
		nearBest(
			Array.filter(offers, ({ attempt: { to, terms } }) =>
				agrees({ context, partner: to, give: terms.give, receive: terms.receive }),
			),
			{ within: Weights.nearEqual, score: ({ score }) => score },
		),
		({ attempt }) => attempt,
	)
}
