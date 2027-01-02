import type { CardVector, DevelopmentCard, SeatId } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { type RoomSnapshot, type SeatColor } from "@settle/protocol"
import { Array, Option, pipe, Record, String as Str } from "effect"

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

const colorNames = { red: "Red", blue: "Blue", orange: "Orange", white: "White" } as const

/** A colour as a name, which is how a table names a bot. */
export const colorNameOf = (color: SeatColor) => colorNames[color]

/** What one room calls each of its seats. */
export type Names = (seat: SeatId) => string

/** What a name must not be on its own: the words the table already uses for its seats. */
const taken = Array.map(["You", ...Record.values(colorNames)], Str.toLowerCase)

/**
 * The seats of a room by their players' names, and by colour where there is none. A name that
 * could mean another seat too says its colour beside it.
 */
export const namesOf = ({ profiles, colors }: Pick<RoomSnapshot, "profiles" | "colors">): Names => {
	const colorName = (seat: SeatId) => colorNameOf(colors[seat])

	const alike = (left: string) => (right: string) =>
		Str.toLowerCase(left) === Str.toLowerCase(right)

	return seat =>
		Array.findFirst(profiles, profile => profile.seat === seat).pipe(
			Option.match({
				onNone: () => colorName(seat),
				onSome: ({ name }) =>
					taken.includes(Str.toLowerCase(name)) ||
					Array.filter(profiles, other => alike(name)(other.name)).length > 1
						? `${name} (${colorName(seat)})`
						: name,
			}),
		)
}

/** How many characters of a name a sentence has room for. Every name the room draws for a guest fits. */
const shortLimit = 14

/** A name cut to fit a sentence, such as `xXDragonSlaye…`. A cut name never breaks at its spaces. */
export const shortName = (name: string) => {
	const characters = Array.fromIterable(name)

	if (characters.length <= shortLimit) return name

	const kept = pipe(
		Array.join(Array.take(characters, shortLimit - 1), ""),
		Str.replace(/[\s#]+$/u, ""),
		Str.replaceAll(" ", "\u00a0"),
	)

	return `${kept}…`
}

/**
 * The seats as sentences at the table call them, with long names cut short. Names that are alike
 * once they are cut say their colours too.
 */
export const shortNamesOf = ({
	profiles,
	colors,
}: Pick<RoomSnapshot, "profiles" | "colors">): Names =>
	namesOf({
		profiles: Array.map(profiles, profile => ({ ...profile, name: shortName(profile.name) })),
		colors,
	})

/** A seat as the subject of a sentence this viewer reads. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- it makes a function of the seat, which is what gets passed on.
export const nameFor =
	(viewer: SeatId, names: Names): Names =>
	seat =>
		seat === viewer ? "You" : names(seat)

const halves = (word: string) => {
	const characters = Array.fromIterable(word)

	return Array.map(Array.split(characters, 2), half => Array.join(half, ""))
}

/**
 * A name in the parts it may be broken between, besides its spaces, when a line is too short:
 * `xXDragonSlayer99` reads better as `xXDragon` and `Slayer99` than broken wherever the line ends.
 * A guest's `Bob#1234` breaks before its number.
 * One long word breaks in the middle, so that no letter or two is left alone.
 */
export const nameParts = (name: string): ReadonlyArray<string> =>
	Array.flatMap(
		Str.split(/(?<=\p{Ll}{2})(?=\p{Lu})|(?<=[_.-])(?=[^\s_.-])|(?<=[^\s#])(?=#\d)/u)(name),
		part => (/^[\p{L}\p{N}]{13,}$/u.test(part) ? halves(part) : [part]),
	)

const joined = (word: "and" | "or") => (names: ReadonlyArray<string>) =>
	Option.match(Array.last(names), {
		onNone: () => "",
		onSome: last =>
			names.length === 1 ? last : `${Array.join(Array.dropRight(names, 1), ", ")} ${word} ${last}`,
	})

/** Names as a list in a sentence, such as `Blue, Orange and White`. */
export const listed = joined("and")

type LackingInput = { readonly asked: CardVector; readonly hand: CardVector }

/** Which of the cards asked for a hand lacks, a sentence each, such as `You have no lumber or ore to give.` */
export const lackingWords = ({ asked, hand }: LackingInput): ReadonlyArray<string> => {
	const none = Array.filter(
		Resource.literals,
		resource => asked[resource] > 0 && hand[resource] === 0,
	)

	const some = Array.filter(
		Resource.literals,
		resource => hand[resource] > 0 && hand[resource] < asked[resource],
	)

	return [
		...(none.length > 0 ? [`You have no ${joined("or")(none)} to give.`] : []),
		...Array.map(
			some,
			resource => `You need ${asked[resource]} ${resource} and have ${hand[resource]}.`,
		),
	]
}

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
