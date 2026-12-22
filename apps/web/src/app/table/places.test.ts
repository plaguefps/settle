import { describe, expect, it } from "vite-plus/test"
import { placesFor } from "./places"

describe("places", () => {
	it("puts the viewer nearest and the rest round the board in turn order", () => {
		expect(placesFor("C", ["A", "B", "C", "D"])).toEqual([
			{ seat: "C", place: "mine" },
			{ seat: "D", place: "west" },
			{ seat: "A", place: "north" },
			{ seat: "B", place: "east" },
		])
	})

	it("leaves the east side empty when three play", () => {
		expect(placesFor("B", ["A", "B", "C"])).toEqual([
			{ seat: "B", place: "mine" },
			{ seat: "C", place: "west" },
			{ seat: "A", place: "north" },
		])
	})
})
