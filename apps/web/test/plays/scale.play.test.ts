import { Effect, Option } from "effect"
import { TestMediaQueries } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { expect } from "vite-plus/test"
import { fitsQuery, type ScaleStep } from "../../src/display/settings"
import { code, frameOf, rollGame } from "../fixtures/room-fixture"
import { byId, opens, openTab, play } from "../harness/room-play"

const table = frameOf({ game: rollGame, viewer: "A", version: 7 })

const room = (step: ScaleStep, fits: boolean) =>
	TestMediaQueries.set(fitsQuery(step), fits).pipe(Effect.andThen(TestHost.settle))

play("the size of the interface is chosen from the steps the window has room for", scripted =>
	Effect.gen(function* () {
		const tab = yield* openTab(Option.some(code))

		yield* opens(scripted.dial(0), table)
		yield* tab.expect(byId("scale-open")).toBeAbsent()

		// One size is nothing to choose from.
		yield* room("0.9", true)
		yield* tab.expect(byId("scale-open")).toBeAbsent()

		yield* room("1", true)
		yield* room("1.25", true)
		yield* room("1.5", true)
		yield* tab.click(byId("scale-open"))
		yield* tab.expect(byId("scale-auto")).toHaveAttribute("aria-checked", "true")
		yield* tab.expect(byId("scale-1.75")).toBeAbsent()

		yield* tab.click(byId("scale-1.5"))
		yield* tab.expect(byId("scale-1.5")).toHaveAttribute("aria-checked", "true")
		expect(scripted.scales).toEqual(["1.5"])

		// The choice stands for when the window is large again.
		yield* room("1.5", false)
		yield* tab.expect(byId("scale-1.25")).toHaveAttribute("aria-checked", "true")
		yield* room("1.5", true)
		yield* tab.expect(byId("scale-1.5")).toHaveAttribute("aria-checked", "true")

		yield* room("1.5", false)
		yield* room("1.25", false)
		yield* room("1", false)
		yield* tab.expect(byId("scale-open")).toBeAbsent()
		expect(scripted.scales).toEqual(["1.5"])
	}).pipe(Effect.provide(TestMediaQueries.layer)),
)
