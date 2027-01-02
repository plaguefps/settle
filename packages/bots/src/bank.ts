import type { MaritimeAttempt, PlayDevelopmentAttempt } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Number as Num, Option, pipe } from "effect"
import { best } from "./board"
import { type Actions, type Context, exposure, type Plan, worth } from "./goal"
import { covers, type Hand, minus, plus, resourceIn } from "./hand"
import { payable } from "./income"

/** Copies of each resource in the game; the bank holds whatever no hand holds. */
const copies = 19

/**
 * What the seat would hold of `resource` with every other hand's. Where the
 * bank is hidden, the other hands count as an even mix.
 */
const allHeld = ({ view, hand }: Pick<Context, "view" | "hand">, resource: Resource): number =>
	Option.match(view.bank, {
		onSome: bank => copies - bank[resource],
		onNone: () => {
			const others = Num.sumAll(
				Array.map(
					Array.filter(view.seats, ({ id }) => id !== view.own.id),
					({ handCount }) => handCount,
				),
			)

			return hand[resource] + Math.floor(others / Resource.literals.length)
		},
	})

/**
 * The hand a development card leaves. Monopoly brings every card of its resource
 * that neither the bank nor the bot holds; the others bring the hand nothing
 * more.
 */
export const afterPlay =
	({ view, hand }: Pick<Context, "view" | "hand">) =>
	(play: PlayDevelopmentAttempt): Hand => {
		switch (play.kind) {
			case "play-year-of-plenty":
				return plus(play.cards)(hand)
			case "play-monopoly":
				return { ...hand, [play.resource]: allHeld({ view, hand }, play.resource) }
			case "play-road-building":
			case "play-knight":
				return hand
		}
	}

/**
 * Whether the bank surely holds the cards a play takes. A thin pile of a hidden bank may hold only
 * one, and a bot that asked for two would be refused, and ask again.
 */
export const surelyPaid =
	({ view }: Pick<Context, "view">) =>
	(play: PlayDevelopmentAttempt): boolean =>
		play.kind !== "play-year-of-plenty" ||
		Option.isSome(view.bank) ||
		Array.every(Resource.literals, resource => play.cards[resource] < 2 || view.piles[resource] > 1)

type BankTowardInput = {
	readonly hand: Hand
	readonly turn: Actions
	readonly cost: Hand
}

/**
 * A bank trade toward `cost`, if any: it receives a card the cost still lacks,
 * and gives only cards the cost does not need. The largest shortfall comes
 * first, then the give with the most left over.
 */
export const bankToward = ({
	hand,
	turn,
	cost,
}: BankTowardInput): Option.Option<MaritimeAttempt> => {
	const left = ({ terms }: MaritimeAttempt) => {
		const give = resourceIn(terms.give)

		return hand[give] - cost[give] - terms.give[give]
	}

	const lacking = ({ terms }: MaritimeAttempt) => {
		const receive = resourceIn(terms.receive)

		return cost[receive] - hand[receive]
	}

	return best(
		Array.filter(turn.maritime, trade => lacking(trade) > 0 && left(trade) >= 0),
		trade => 100 * lacking(trade) + left(trade),
	)
}

type ChooseMaritimeInput = {
	readonly context: Context
	readonly goal: Plan
	readonly turn: Actions
}

/**
 * A trade with the bank: toward the goal when the bank makes up for everything
 * missing; otherwise, with more cards than a seven allows, whichever trade
 * leaves the best hand after what a seven would cost, if one beats keeping it.
 * Each trade leaves fewer cards, so a turn's trades end.
 */
export const chooseMaritime = ({
	context,
	goal: { cost },
	turn,
}: ChooseMaritimeInput): Option.Option<MaritimeAttempt> => {
	const { hand, income } = context

	if (covers(cost)(hand)) return Option.none()

	const value = (cards: Hand) => worth(context)(cards) - exposure(context)(cards)

	const after = ({ terms }: MaritimeAttempt) => plus(terms.receive)(minus(terms.give)(hand))

	return pipe(
		payable(income)(cost)(hand) ? bankToward({ hand, turn, cost }) : Option.none(),
		Option.orElse(() =>
			exposure(context)(hand) === 0
				? Option.none()
				: best(turn.maritime, trade => value(after(trade))).pipe(
						Option.filter(trade => value(after(trade)) > value(hand)),
					),
		),
	)
}
