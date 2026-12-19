import type { Hand } from "./hand"
import { BuildingCosts, DevelopmentCost } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { pipe } from "effect"
import { deficit, none, plus } from "./hand"
import { Weights } from "./weights"

/** What a seat earns: the cards it expects in one round of the table, and its bank rates. */
export type Income = { readonly cards: Hand; readonly rates: Hand }

/**
 * Whether the bank alone turns `hand` into one that covers `cost`: the cards
 * above the cost, in whole trades, make up for every missing one.
 */
export const payable =
	({ rates }: Pick<Income, "rates">) =>
	(cost: Hand) =>
	(hand: Hand): boolean => {
		let balance = 0

		for (const r of Resource.literals) {
			const spare = hand[r] - cost[r]
			balance += spare < 0 ? spare : Math.floor(spare / rates[r])
		}

		return balance >= 0
	}

/**
 * Rounds until `hand` is expected to cover `cost`: none when it
 * does now, and next to none when the bank can make up the difference. Otherwise
 * it is how long the average income takes to bring the missing cards, or spare
 * cards to trade for them, at most `Weights.maxRounds`.
 *
 * What is missing, less what the spare cards buy, falls in a convex curve of
 * straight pieces, so each step along the present slope lands on or before the
 * answer, and a step for each piece reaches it.
 */
export const roundsTo =
	(income: Income) =>
	(cost: Hand) =>
	(hand: Hand): number => {
		if (payable(income)(cost)(hand)) return Weights.bankTrade * deficit(cost)(hand)
		const { cards, rates } = income
		let rounds = 0

		for (let piece = 0; piece <= 2 * Resource.literals.length; piece++) {
			let missing = 0
			let slope = 0

			for (const r of Resource.literals) {
				const spare = hand[r] + cards[r] * rounds - cost[r]
				const short = spare < -1e-9
				missing -= short ? spare : spare / rates[r]
				slope += short ? cards[r] : cards[r] / rates[r]
			}

			if (missing <= 1e-9) break

			if (slope === 0) return Weights.maxRounds
			rounds += missing / slope

			if (rounds >= Weights.maxRounds) return Weights.maxRounds
		}

		// Whole trades are not possible yet, so it takes another roll at least.
		return Math.max(rounds, Weights.minRounds)
	}

const newSettlement = pipe(BuildingCosts.settlement, plus(BuildingCosts.road))

/**
 * Points a round an income is good for: what each staple purchase brings over
 * the rounds it takes from an empty hand. So cards that go together, and ports
 * for what there is too much of, count for what they save.
 */
export const speed = (income: Income): number => {
	const rounds = roundsTo(income)

	return (
		1 / rounds(newSettlement)(none) +
		1 / rounds(BuildingCosts.city)(none) +
		Weights.developmentPoints / rounds(DevelopmentCost)(none)
	)
}
