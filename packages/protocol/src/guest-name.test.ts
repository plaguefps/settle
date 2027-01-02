import { Option, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { chosenPart, GuestName, guestNameIn } from "./index"

const accepts = (name: string) => Option.isSome(Schema.decodeOption(GuestName)(name))

describe("the name a guest chooses", () => {
	it.each([
		"Bob",
		"Mary Ann",
		"Zoë",
		"Łukasz",
		"李小龍",
		"Dr. No",
		"🦊 Fox",
		"Redford",
		"abcdefghijklmnop",
	])("may be %s", name => {
		expect(guestNameIn(name)).toEqual(Result.succeed(name))
		expect(accepts(name)).toBe(true)
	})

	it.each([
		["", "empty"],
		["   ", "empty"],
		["\u200b\u3164\u2800", "empty"],
		["abcdefghijklmnopq", "too-long"],
		["Bob#1234", "number-sign"],
		["blue", "reserved"],
		[" You ", "reserved"],
	] as const)("may not be %j", (text, problem) => {
		expect(guestNameIn(text)).toEqual(Result.fail(problem))
		expect(accepts(text)).toBe(false)
	})

	it.each([
		["  Bob \n Ross ", "Bob Ross"],
		["Bo\u202eb", "Bob"],
		["R\u200bed Fox", "Red Fox"],
		["Z\u0301\u0301\u0301\u0301a", "Z\u0301\u0301a"],
		["Bob\ud800", "Bob"],
	])("is cleaned from %j before it is sent, and never after", (text, name) => {
		expect(guestNameIn(text)).toEqual(Result.succeed(name))
		expect(accepts(text)).toBe(false)
	})

	it("is told apart from its number", () => {
		expect(chosenPart("Bob#1234")).toBe("Bob")
		expect(chosenPart("Bob")).toBe("Bob")
	})
})
