import { Array, Schema } from "effect"

export const DevelopmentCard = Schema.Literals([
	"knight",
	"victory-point",
	"road-building",
	"year-of-plenty",
	"monopoly",
])

export type DevelopmentCard = typeof DevelopmentCard.Type

export const ActionCard = Schema.Literals(["knight", "road-building", "year-of-plenty", "monopoly"])

export const CardCollection = Schema.Array(DevelopmentCard).check(Schema.isMaxLength(25))

export const DevelopmentHand = Schema.Struct({
	ready: CardCollection,
	new: CardCollection,
	played: Schema.Array(ActionCard).check(Schema.isMaxLength(25)),
})

const distribution = {
	knight: 14,
	"victory-point": 5,
	"road-building": 2,
	"year-of-plenty": 2,
	monopoly: 2,
} satisfies Record<DevelopmentCard, number>

export const standardDeck = (): readonly DevelopmentCard[] =>
	Array.flatMap(DevelopmentCard.literals, kind => Array.replicate(kind, distribution[kind]))

export const completeDeck = (cards: readonly DevelopmentCard[]) =>
	Array.every(
		DevelopmentCard.literals,
		kind => Array.filter(cards, card => card === kind).length === distribution[kind],
	)

export const DevelopmentDeck = CardCollection.check(Schema.makeFilter(completeDeck))
