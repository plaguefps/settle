import type {
	ConfirmTradeAttempt,
	ProposeTradeAttempt,
	SeatId,
	TradeTerms,
	TurnToken,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Order, pipe } from "effect"
import { best, nearBest } from "./board"
import { type Context, type Plan, publicSeat, worth } from "./goal"
import { deficit, type Hand, minus, none, plus, total } from "./hand"
import { Weights } from "./weights"

type AgreesInput = {
	readonly context: Context
	readonly partner: SeatId
	readonly give: Hand
	readonly receive: Hand
}

/**
 * Whether the bot takes a trade with `partner` in which it gives `give` and
 * receives `receive`. The bot's own offers pass the same test. It agrees only
 * to a trade that raises what its hand is worth, so no run of trades can leave
 * it worse off by its own measure.
 */
export const agrees = ({ context, partner, give, receive }: AgreesInput): boolean => {
	const { hand } = context
	const value = worth(context)

	return (
		total(give) - total(receive) <= Weights.tradeOverpay &&
		Option.exists(
			publicSeat(partner)(context),
			seat => context.view.rules.pointsToWin - seat.points > Weights.tradePointsShort,
		) &&
		value(pipe(hand, minus(give), plus(receive))) > value(hand)
	)
}

type ChooseOfferInput = {
	readonly context: Context
	readonly goal: Plan
	readonly proposal: TurnToken
}

/**
 * The open-table offers about equally good, if any: one card the goal lacks,
 * for two spare cards where the bank rate is worse, or for one. Spare cards are
 * the ones the goal does not need. It offers only near its goal, and only when
 * at least one other seat holds a card, passes `agrees`, and has buildings that
 * produce the wanted resource. It prefers the terms with the best-matching
 * partner at the table.
 */
export const chooseOffer = ({
	context,
	goal: { cost },
	proposal,
}: ChooseOfferInput): ReadonlyArray<ProposeTradeAttempt> => {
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

	const partners = Array.map(
		Array.filter(context.view.seats, seat => seat.id !== board.seat && seat.handCount >= 1),
		seat => ({
			seat: seat.id,
			produces: board.incomeOf(board.occupancy.buildings, seat.id).cards,
		}),
	)

	const offers = Array.flatMap(wanted, receive =>
		Array.flatMap(gives, ({ resource, count }) => {
			const terms: TradeTerms = {
				give: { ...none, [resource]: count },
				receive: { ...none, [receive]: 1 },
			}

			const scores = Array.map(
				Array.filter(
					partners,
					({ seat, produces }) =>
						produces[receive] > 0 &&
						agrees({ context, partner: seat, give: terms.give, receive: terms.receive }),
				),
				({ produces }) =>
					produces[receive] -
					Weights.offerProduced * produces[resource] +
					Weights.offerSpare * spare(resource) +
					(count === 1 ? 0 : Weights.offerTwo),
			)

			return Array.isReadonlyArrayNonEmpty(scores)
				? [
						{
							attempt: {
								kind: "propose-trade" as const,
								expected: proposal,
								terms,
							},
							score: Array.max(scores, Order.Number),
						},
					]
				: []
		}),
	)

	return Array.map(
		nearBest(offers, { within: Weights.nearEqual, score: ({ score }) => score }),
		({ attempt }) => attempt,
	)
}

type ChooseConfirmationInput = {
	readonly context: Context
	readonly confirmations: ReadonlyArray<ConfirmTradeAttempt>
}

/**
 * The best confirmation the bot agrees to, preferring the highest gain in hand
 * worth; none if no partner's terms pass `agrees`.
 */
export const chooseConfirmation = ({
	context,
	confirmations,
}: ChooseConfirmationInput): Option.Option<ConfirmTradeAttempt> => {
	const value = worth(context)
	const { hand } = context
	const current = value(hand)

	return best(
		Array.filter(confirmations, ({ partner, terms }) =>
			agrees({ context, partner, give: terms.give, receive: terms.receive }),
		),
		({ terms }) => value(pipe(hand, minus(terms.give), plus(terms.receive))) - current,
	)
}
