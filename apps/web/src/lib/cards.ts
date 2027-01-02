import type { CardVector } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array } from "effect"

/** One count per resource. */
export const cardsOf = (count: (resource: Resource) => number): CardVector => ({
	lumber: count("lumber"),
	brick: count("brick"),
	wool: count("wool"),
	grain: count("grain"),
	ore: count("ore"),
})

export const noCards = cardsOf(() => 0)

export const totalOf = (cards: CardVector) =>
	Array.reduce(Resource.literals, 0, (sum, resource) => sum + cards[resource])

const changed = (delta: number) => (resource: Resource) => (cards: CardVector) =>
	cardsOf(each => cards[each] + (each === resource ? delta : 0))

/** The cards with one more of a resource. */
export const addCard = changed(1)

/** The cards with one less of a resource. */
export const takeCard = changed(-1)

/** Whether `cards` holds at least `needed`. */
export const covers = (needed: CardVector) => (cards: CardVector) =>
	Array.every(Resource.literals, resource => cards[resource] >= needed[resource])
