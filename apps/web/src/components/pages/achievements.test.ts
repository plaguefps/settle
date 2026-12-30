import { Array, Effect } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { expect as assert, describe, it } from "vite-plus/test"
import { css, text } from "../../../test/harness/scene"
import { achievementPicture } from "../../art/achievements"
import { categories } from "../../lib/achievements"
import { AchievementsPage } from "./achievements"

const { role } = HtmlLocator

const all = Array.flatMap(categories, ({ achievements }) => achievements)

type Page = HtmlScene.Steps<typeof AchievementsPage>

const run = (steps: (page: Page) => Page) =>
	Effect.gen(function* () {
		const page = yield* HtmlScene.make(AchievementsPage, {})

		steps(page)
	}).pipe(Effect.scoped, Effect.runSync)

describe("achievements", () => {
	it("has a picture for every achievement, and no id twice", () => {
		assert(Array.filter(all, ({ id }) => achievementPicture(id)._tag === "None")).toEqual([])
		assert(new Set(Array.map(all, ({ id }) => id)).size).toBe(all.length)
	})

	it("asks more of each tier than of the one before", () => {
		for (const { id, earned } of all)
			if (earned.kind === "tiers")
				assert(
					Array.every(
						Array.zip(earned.counts, Array.drop(earned.counts, 1)),
						([lower, higher]) => lower < higher,
					),
					id,
				).toBe(true)
	})

	it("holds up a badge in the tier that is picked", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AchievementsPage, {})
			const held = css('[data-slot="badge"]')

			yield* page.click(css("#badge-settled-in"))
			yield* page.expect(role("dialog", { name: "Settled In" })).toExist()
			yield* page.expect(held).toHaveAttribute("data-rim", "diamond")
			yield* page.click(css("#tier-gold"))
			yield* page.expect(held).toHaveAttribute("data-rim", "gold")
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise))

	it("offers no tiers for a badge that is earned once", () => {
		run(s =>
			s
				.click(css("#badge-haggler"))
				.expect(role("dialog", { name: "Haggler" }))
				.toExist()
				.expect(role("radiogroup"))
				.toBeAbsent(),
		)
	})

	it("does not tell what a secret one is", () => {
		run(s => s.expect(text("Dry Spell")).toBeAbsent().expect(css("#badge-dry-spell")).toBeAbsent())
	})
})
