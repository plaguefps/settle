import type { GameRules } from "./rules"
import type { Resource } from "@settle/game-model"
import { Option, Schema } from "effect"

/** The copies of each resource, and of the development cards, that a game starts with. */
const fullPiles = { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19, development: 25 } as const

/** The development cards in a new deck. */
export const deckSize = fullPiles.development

/**
 * How thick a pile of the bank looks: none is empty, and each step after it is up to another
 * quarter of a full pile.
 */
export const PileSize = Schema.Literals([0, 1, 2, 3, 4])

export type PileSize = typeof PileSize.Type

export const BankPiles = Schema.Struct({
	brick: PileSize,
	lumber: PileSize,
	wool: PileSize,
	grain: PileSize,
	ore: PileSize,
	development: PileSize,
})

export type BankPiles = typeof BankPiles.Type

type PileSizeInput = {
	readonly pile: keyof typeof fullPiles
	readonly count: number
}

export const pileSize = ({ pile, count }: PileSizeInput): PileSize => {
	const share = count / fullPiles[pile]

	if (share <= 0) return 0

	if (share <= 0.25) return 1

	if (share <= 0.5) return 2

	return share <= 0.75 ? 3 : 4
}

type BankInViewInput = {
	readonly rules: Pick<GameRules, "bankHidden">
	readonly cards: Readonly<Record<Resource, number>>
	/** The development cards nobody has bought. */
	readonly deck: number
}

/** What every seat sees of the bank: its counts unless the rules hide them, and always its piles. */
export const bankInView = ({ rules, cards, deck }: BankInViewInput) => ({
	bank: rules.bankHidden ? Option.none() : Option.some(cards),
	deck: rules.bankHidden ? Option.none() : Option.some(deck),
	piles: {
		brick: pileSize({ pile: "brick", count: cards.brick }),
		lumber: pileSize({ pile: "lumber", count: cards.lumber }),
		wool: pileSize({ pile: "wool", count: cards.wool }),
		grain: pileSize({ pile: "grain", count: cards.grain }),
		ore: pileSize({ pile: "ore", count: cards.ore }),
		development: pileSize({ pile: "development", count: deck }),
	},
})
