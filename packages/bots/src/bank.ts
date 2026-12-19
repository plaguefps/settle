import type { MaritimeAttempt, PlayDevelopmentAttempt } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, pipe } from "effect"
import { best } from "./board"
import { type Actions, type Context, exposure, type Plan, worth } from "./goal"
import { covers, type Hand, plus } from "./hand"
import { payable } from "./income"

/** Copies of each resource in the game; the bank holds whatever no hand holds. */
const copies = 19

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
				return { ...hand, [play.resource]: copies - view.bank[play.resource] }
			case "play-road-building":
			case "play-knight":
				return hand
		}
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
}: {
	readonly hand: Hand
	readonly turn: Actions
	readonly cost: Hand
}): Option.Option<MaritimeAttempt> => {
	const left = (give: Resource) => hand[give] - cost[give] - turn.rates[give]

	return best(
		Array.filter(
			turn.maritime,
			({ give, receive }) => hand[receive] < cost[receive] && left(give) >= 0,
		),
		({ give, receive }) => 100 * (cost[receive] - hand[receive]) + left(give),
	)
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
}: {
	readonly context: Context
	readonly goal: Plan
	readonly turn: Actions
}): Option.Option<MaritimeAttempt> => {
	const { hand, income } = context

	if (covers(cost)(hand)) return Option.none()

	const value = (cards: Hand) => worth(context)(cards) - exposure(context)(cards)

	const after = ({ give, receive }: MaritimeAttempt) => ({
		...hand,
		[give]: hand[give] - turn.rates[give],
		[receive]: hand[receive] + 1,
	})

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
