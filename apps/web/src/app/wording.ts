import type { CardVector, DevelopmentCard, SeatId } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array } from "effect"

type DevelopmentCardWords = { readonly name: string; readonly one: string }

/** Cards as a list, such as `2 wool, 1 ore`. */
export const formatCards = (cards: CardVector) =>
	Array.join(
		Array.map(
			Array.filter(Resource.literals, resource => cards[resource] > 0),
			resource => `${cards[resource]} ${resource}`,
		),
		", ",
	)

export const formatCount = (noun: string) => (count: number) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`

/** A seat as the subject of a sentence this viewer reads. */
export const nameFor = (viewer: SeatId) => (seat: SeatId) =>
	seat === viewer ? "You" : `Seat ${seat}`

/** A development card by name, and as it reads after "bought" or "played". */
export const developmentWords = {
	knight: { name: "Knight", one: "a Knight" },
	"road-building": { name: "Road Building", one: "Road Building" },
	"year-of-plenty": { name: "Year of Plenty", one: "Year of Plenty" },
	monopoly: { name: "Monopoly", one: "Monopoly" },
	"victory-point": { name: "Victory Point", one: "a Victory Point" },
} as const satisfies Record<DevelopmentCard, DevelopmentCardWords>
