import { Option, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { avatarAt, avatarKey, avatarUrl, profileOf } from "./profile"

const nameOf = (name: string) =>
	Option.map(profileOf({ name, avatar: Option.none() }), profile => profile.name)

describe("a player's name at the table", () => {
	it.each([
		["Ada Lovelace", "Ada Lovelace"],
		["  Ada\n\tLovelace ", "Ada Lovelace"],
		// It would write the rest of the line from right to left.
		["Ada\u202Eecalevol", "Adaecalevol"],
		["A\u0301\u0302\u0303\u0304da", "A\u0301\u0302da"],
		["Maximilian von Strathmore", "Maximilian von Stra…"],
		[Str.repeat(21)("👑"), `${Str.repeat(19)("👑")}…`],
	])("shows %j as %j", (name, shown) => {
		expect(nameOf(name)).toEqual(Option.some(shown))
	})

	it("leaves a player whose name shows nothing a guest", () => {
		expect(nameOf(" \u200B\u200D ")).toEqual(Option.none())
	})
})

describe("a player's picture", () => {
	it.each([
		[
			"https://cdn.discordapp.com/avatars/80351110224678912/a_a1b2.gif",
			"a_a1b2",
			"https://cdn.discordapp.com/avatars/80351110224678912/a_a1b2.webp?size=128",
		],
		[
			"https://cdn.discordapp.com/embed/avatars/3.png",
			"3",
			"https://cdn.discordapp.com/embed/avatars/3.png",
		],
	])("knows Discord's own, whose key says nothing of the account", (image, key, url) => {
		const avatar = avatarAt(image)

		expect(Option.map(avatar, avatarKey)).toEqual(Option.some(key))
		expect(Option.map(avatar, avatarUrl)).toEqual(Option.some(url))
	})

	it.each([
		"https://example.com/avatars/1/a1b2.png",
		"https://cdn.discordapp.com/attachments/1/2/cat.png",
		"https://cdn.discordapp.com/avatars/1/../../attachments/1/a1b2.png",
		"http://cdn.discordapp.com/avatars/1/a1b2.png",
	])("takes nothing else: %s", image => {
		expect(avatarAt(image)).toEqual(Option.none())
	})
})
