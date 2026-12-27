import { Array, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { nameParts, namesOf } from "./wording"

const roster = ["A", "B", "C", "D"] as const

const called = (names: Partial<Record<(typeof roster)[number], string>>) =>
	Array.map(
		roster,
		namesOf(
			Array.flatMap(roster, seat =>
				Option.fromUndefinedOr(names[seat]).pipe(
					Option.map(name => ({ seat, name, avatar: Option.none() })),
					Option.toArray,
				),
			),
		),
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
	])("breaks %s between its words", (name, parts) => {
		expect(nameParts(name)).toEqual(parts)
	})
})
