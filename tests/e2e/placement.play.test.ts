import { Locator } from "@effect/ui/testing"
import { ServerFrame } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
import { Effect, Schema, String as Str } from "effect"
import { describe, expect } from "vite-plus/test"
import { expectConverged, logged, places, play, received, startGame } from "./table"

const roll = byId("roll")

/** The resource lists a tab shows: one for each hand it can see. */
const hands = (inside: Locator.Locator) => Locator.inside(inside, Locator.tag("dl"))

const summaries = Locator.attr("aria-label", "Seats and initial resources")

describe("a game", () => {
	play("is placed and rolled from three tabs, which agree after every move", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startGame(table)

			const tabs = [A, B, C]

			const order = [
				["A", A],
				["B", B],
				["C", C],
				["C", C],
				["B", B],
				["A", A],
			] as const

			for (const [seat, tab] of order)
				for (const piece of ["settlement", "road"] as const) {
					const target = yield* places(tab, piece)

					for (const { page } of tabs)
						yield* page.expect(logged(`Seat ${seat} placed a ${piece} at ${target}.`)).toExist()

					yield* expectConverged(table, tabs)
				}

			yield* B.page.expect(roll).toBeAbsent()
			yield* C.page.expect(roll).toBeAbsent()
			yield* A.page.click(roll)

			const [rolled] = yield* Effect.fromNullishOr(
				/Seat A rolled \d \+ \d = \d+\./.exec(A.page.root.text()),
			)

			for (const { page } of tabs) {
				yield* page.expect(logged(rolled)).toExist()
				yield* page.expect(hands(summaries)).toHaveCount(1)
			}

			yield* expectConverged(table, tabs)

			for (const [seat, color, tab] of [
				["A", "red", A],
				["B", "blue", B],
				["C", "orange", C],
			] as const) {
				yield* tab.page
					.expect(hands(Locator.attr("aria-label", `Seat ${seat} (${color})`)))
					.toHaveCount(1)

				const frames = received(tab)

				expect(frames.length).toBeGreaterThan(12)

				for (const text of frames) {
					const message = yield* Schema.decodeEffect(ServerFrame)(text)

					expect(Str.split('"hand"')(text).length - 1).toBeLessThanOrEqual(1)

					if (message.kind !== "view") continue
					expect(message.view.viewer).toBe(seat)

					if (message.view.kind !== "lobby") expect(message.view.view.own.id).toBe(seat)
				}
			}
		}),
	)
})
