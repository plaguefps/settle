import type { CardVector, DevelopmentCard, PublicSeat, SeatId } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"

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

/** The colour each seat plays, as the engine's roster deals them. The lobby shows them before a view names them. */
export const seatColors = {
	A: "red",
	B: "blue",
	C: "orange",
	D: "white",
} as const satisfies Record<SeatId, PublicSeat["color"]>

const colorNames = { red: "Red", blue: "Blue", orange: "Orange", white: "White" } as const

/** A player by their colour, which is how a table names its players. */
export const seatName = (seat: SeatId) => colorNames[seatColors[seat]]

/** A seat as the subject of a sentence this viewer reads. */
export const nameFor = (viewer: SeatId) => (seat: SeatId) =>
	seat === viewer ? "You" : seatName(seat)

/** Names as a list in a sentence, such as `Blue, Orange and White`. */
export const listed = (names: ReadonlyArray<string>) =>
	Option.match(Array.last(names), {
		onNone: () => "",
		onSome: last =>
			names.length === 1 ? last : `${Array.join(Array.dropRight(names, 1), ", ")} and ${last}`,
	})

/** A development card by name, and as it reads after "bought" or "played". */
export const developmentWords = {
	knight: { name: "Knight", one: "a Knight" },
	"road-building": { name: "Road Building", one: "Road Building" },
	"year-of-plenty": { name: "Year of Plenty", one: "Year of Plenty" },
	monopoly: { name: "Monopoly", one: "Monopoly" },
	"victory-point": { name: "Victory Point", one: "a Victory Point" },
} as const satisfies Record<DevelopmentCard, DevelopmentCardWords>
