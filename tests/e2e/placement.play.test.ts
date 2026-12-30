import { ServerFrame } from "@settle/protocol"
import { Effect, Schema, String as Str } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	expectConverged,
	logged,
	namesAt,
	places,
	play,
	received,
	roll,
	seatCard,
	startGame,
} from "./table"

/** The resource lists a tab shows: one for each hand it can see. */
const hands = Locator.attr("data-slot", "resources")

describe("a game", () => {
	play("is placed and rolled from three tabs, which agree after every move", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startGame(table)
			const names = yield* namesAt(table)

			const tabs = [A, B, C]

			const order = [
				["A", A],
				["B", B],
				["C", C],
				["C", C],
				["B", B],
				["A", A],
			] as const

			for (const [turn, [seat, tab]] of order.entries())
				for (const [piece, named] of [
					["settlement", "Settlement"],
					["road", "Road"],
				] as const) {
					yield* places(tab, piece)

					// Seats place in order and then back again, so the second half is each one's second piece.
					for (const each of tabs)
						yield* each.page
							.expect(logged(`${each === tab ? "You" : names(seat)} placed a ${named}`))
							.toHaveCount(turn < 3 ? 1 : 2)

					yield* expectConverged(table, tabs)
				}

			yield* B.page.expect(roll).toBeAbsent()
			yield* C.page.expect(roll).toBeAbsent()
			yield* A.page.click(roll)

			const [, rolled] = yield* Effect.fromNullishOr(/You rolled (\d+)/.exec(A.page.root.text()))

			yield* B.page.expect(logged(`${names("A")} rolled ${rolled}`)).toExist()
			yield* C.page.expect(logged(`${names("A")} rolled ${rolled}`)).toExist()
			yield* expectConverged(table, tabs)

			for (const [seat, tab] of [
				["A", A],
				["B", B],
				["C", C],
			] as const) {
				yield* tab.page.expect(hands).toHaveCount(1)
				yield* tab.page
					.expect(Locator.inside(seatCard(seat), Locator.text("You", { exact: true })))
					.toExist()

				const frames = received(tab)

				expect(frames.length).toBeGreaterThan(12)

				for (const text of frames) {
					const message = yield* Schema.decodeEffect(ServerFrame)(text)

					expect(Str.split('"hand"')(text).length - 1).toBeLessThanOrEqual(1)

					if (message.kind !== "snapshot") continue
					expect(message.stage.viewer).toBe(seat)

					if (message.stage.kind !== "lobby") expect(message.stage.view.own.id).toBe(seat)
				}
			}
		}),
	)
})
