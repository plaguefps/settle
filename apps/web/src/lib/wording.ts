import type { CardVector, DevelopmentCard, PublicSeat, SeatId } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"

type DevelopmentCardWords = {
	readonly name: string
	readonly one: string
	/** What it does, in a few words. */
	readonly does: string
	/** What it does, in full. */
	readonly rule: string
}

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

/** A development card by name, as it reads after "bought" or "played", and what it does. */
export const developmentWords = {
	knight: {
		name: "Knight",
		one: "a Knight",
		does: "Move the robber",
		rule: "Move the robber to another tile, then take a card from a player beside it.",
	},
	"road-building": {
		name: "Road Building",
		one: "Road Building",
		does: "Place 2 free roads",
		rule: "Place 2 roads for free.",
	},
	"year-of-plenty": {
		name: "Year of Plenty",
		one: "Year of Plenty",
		does: "Take any 2 cards",
		rule: "Take any 2 resource cards from the bank.",
	},
	monopoly: {
		name: "Monopoly",
		one: "Monopoly",
		does: "Take all of one kind",
		rule: "Name a resource. Every other player gives you all they have of it.",
	},
	"victory-point": {
		name: "Victory Point",
		one: "a Victory Point",
		does: "1 point",
		rule: "Worth 1 point. It counts by itself, and the others see it only when you win.",
	},
} as const satisfies Record<DevelopmentCard, DevelopmentCardWords>
