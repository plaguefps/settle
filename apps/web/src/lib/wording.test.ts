import { standardColors } from "@settle/protocol"
import { Array, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { cardsOf } from "./cards"
import { lackingWords, nameParts, namesOf, shortName, shortNamesOf } from "./wording"

const roster = ["A", "B", "C", "D"] as const

const called = (
	names: Partial<Record<(typeof roster)[number], string>>,
	naming: typeof namesOf = namesOf,
) =>
	Array.map(
		roster,
		naming({
			colors: standardColors,
			profiles: Array.flatMap(roster, seat =>
				Option.fromUndefinedOr(names[seat]).pipe(
					Option.map(name => ({ seat, name, avatar: Option.none(), guest: false })),
					Option.toArray,
				),
			),
		}),
	)

describe("what a room calls its seats", () => {
	it("uses the players' names, and colours for the rest", () => {
		expect(called({ A: "Ada", C: "Grace" })).toEqual(["Ada", "Blue", "Grace", "White"])
	})

	it("tells apart players of one name, and those named like a seat", () => {
		expect(called({ A: "Ada", B: "ada", C: "Blue", D: "you" })).toEqual([
			"Ada (Red)",
			"ada (Blue)",
			"Blue (Orange)",
			"you (White)",
		])
	})
})

describe("a name in a sentence", () => {
	it.each([
		["Viktor#1234", "Viktor#1234"],
		["fourteen chars", "fourteen chars"],
		["xXDragonSlayer99#1234", "xXDragonSlaye…"],
		["Bartholomew F. Finnegan", "Bartholomew\u00a0F…"],
		["Anna Christi Maria", "Anna\u00a0Christi…"],
		["Thunderstorm#1234", "Thunderstorm…"],
		["🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉", "🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉🐉…"],
	])("shows %s as %s", (name, short) => {
		expect(shortName(name)).toBe(short)
	})

	it("says the colours of players whose names are alike once cut", () => {
		expect(
			called({ A: "MaximilianAlexander", B: "MaximilianAlexandra", C: "Grace" }, shortNamesOf),
		).toEqual(["MaximilianAle… (Red)", "MaximilianAle… (Blue)", "Grace", "White"])
	})
})

describe("a name too long for its line", () => {
	it.each([
		["xXDragonSlayer99Xx", ["xXDragon", "Slayer99Xx"]],
		["dragon_slayer.99", ["dragon_", "slayer.", "99"]],
		["Grace Hopper", ["Grace Hopper"]],
		["McDonald", ["McDonald"]],
		["plaguefps", ["plaguefps"]],
		["thunderstormchaser", ["thunderst", "ormchaser"]],
		["Bartholomew Finnegan", ["Bartholomew Finnegan"]],
		["__", ["__"]],
		["Bob#1234", ["Bob", "#1234"]],
	])("breaks %s between its words", (name, parts) => {
		expect(nameParts(name)).toEqual(parts)
	})
})

describe("what a hand lacks for an offer", () => {
	const hand = { ...cardsOf(() => 0), wool: 1, ore: 2 }

	const lacks = (asked: Partial<typeof hand>) =>
		lackingWords({ asked: { ...cardsOf(() => 0), ...asked }, hand })

	it("says nothing when it holds every card asked for", () => {
		expect(lacks({ wool: 1, ore: 2 })).toEqual([])
	})

	it("names the kinds it has none of together, and counts each it has too few of", () => {
		expect(lacks({ lumber: 1 })).toEqual(["You have no lumber to give."])
		expect(lacks({ lumber: 2, grain: 1, brick: 1, wool: 2, ore: 1 })).toEqual([
			"You have no lumber, brick or grain to give.",
			"You need 2 wool and have 1.",
		])
	})
})
